//! Handle-only erasure. Commit marker state: EOF 0=live, EOF 1=dead (contents ignored).
//! EOF extension (not a write/rename) is the logical visibility point.
//! Successful sync_all on the retained writable marker MUST precede disposal,
//! including on resume. This qualifies ordinary process interruption only;
//! filesystem/device power-loss ordering and secure erase are not guaranteed.
//! Keep this marker until every attested payload and directory has disappeared.
//! A partial erase remains resumable; unknown objects are never adopted.
use super::*;
use crate::history_policy::{RetentionDecision, RetentionPolicy};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DeleteOutcome {
    Absent,
    /// Purge only: validated live entry is not expired.
    Kept,
    Erased,
    /// Logically absent; physical cleanup must be retried by ID. Not a durable
    /// acknowledgement: a sync failure preserves all remaining payloads.
    Deferred,
}
#[derive(Debug)]
pub struct PurgeCursor {
    store_id: String,
    now: TimestampInput,
    ids: Vec<String>,
    offset: usize,
}
#[derive(Debug)]
pub struct PurgePage {
    pub scanned: usize,
    pub erased: usize,
    pub deferred: usize,
    pub kept: usize,
    pub refused: usize,
    pub absent: usize,
    pub next: Option<PurgeCursor>,
}
impl Store {
    /// At most MAX_LIST candidates per call, one immutable now per snapshot.
    /// Cursor owns at most MAX_SCAN opaque IDs, not paths. Invalid/unsafe live
    /// candidates are preserved and counted, never silently called deleted.
    pub fn purge_expired(
        &self,
        now: TimestampInput,
        limit: usize,
        cursor: Option<PurgeCursor>,
    ) -> io::Result<PurgePage> {
        if limit == 0 || limit > MAX_LIST {
            return Err(invalid("purge limit"));
        }
        let _guard = self.gate.lock().map_err(|_| invalid("poisoned store"))?;
        let mut cursor = match cursor {
            Some(cursor) => cursor,
            None => PurgeCursor {
                store_id: self.store_id.clone(),
                now,
                ids: scan_ids(&self.root.join("entries"))?,
                offset: 0,
            },
        };
        if cursor.store_id != self.store_id || cursor.now != now {
            return Err(invalid("foreign purge cursor or changed now"));
        }
        let policy = RetentionPolicy::new(cursor.now);
        let end = (cursor.offset + limit).min(cursor.ids.len());
        let mut page = PurgePage {
            scanned: end - cursor.offset,
            erased: 0,
            deferred: 0,
            kept: 0,
            refused: 0,
            absent: 0,
            next: None,
        };
        for id in &cursor.ids[cursor.offset..end] {
            match self.delete_inner(id, Some(&policy), &mut |_| Ok(()), &mut File::sync_all) {
                Ok(DeleteOutcome::Absent) => page.absent += 1,
                Ok(DeleteOutcome::Kept) => page.kept += 1,
                Ok(DeleteOutcome::Erased) => page.erased += 1,
                Ok(DeleteOutcome::Deferred) => page.deferred += 1,
                Err(_) => page.refused += 1,
            }
        }
        cursor.offset = end;
        if end < cursor.ids.len() {
            page.next = Some(cursor);
        }
        Ok(page)
    }
    pub fn delete(&self, id: &str) -> io::Result<DeleteOutcome> {
        self.delete_checked(id, &mut |_| Ok(()))
    }
    #[cfg(test)]
    pub(crate) fn delete_with_checkpoint(
        &self,
        id: &str,
        mut checkpoint: impl FnMut(&str) -> io::Result<()>,
    ) -> io::Result<DeleteOutcome> {
        self.delete_checked(id, &mut checkpoint)
    }
    fn delete_checked(
        &self,
        id: &str,
        checkpoint: &mut impl FnMut(&str) -> io::Result<()>,
    ) -> io::Result<DeleteOutcome> {
        self.delete_checked_sync(id, checkpoint, &mut File::sync_all)
    }
    #[cfg(test)]
    pub(crate) fn delete_with_sync(
        &self,
        id: &str,
        mut sync: impl FnMut(&File) -> io::Result<()>,
    ) -> io::Result<DeleteOutcome> {
        self.delete_checked_sync(id, &mut |_| Ok(()), &mut sync)
    }
    fn delete_checked_sync(
        &self,
        id: &str,
        checkpoint: &mut impl FnMut(&str) -> io::Result<()>,
        sync: &mut impl FnMut(&File) -> io::Result<()>,
    ) -> io::Result<DeleteOutcome> {
        id_ok(id)?;
        let _guard = self.gate.lock().map_err(|_| invalid("poisoned store"))?;
        self.delete_inner(id, None, checkpoint, sync)
    }
    fn delete_inner(
        &self,
        id: &str,
        policy: Option<&RetentionPolicy>,
        checkpoint: &mut impl FnMut(&str) -> io::Result<()>,
        sync: &mut impl FnMut(&File) -> io::Result<()>,
    ) -> io::Result<DeleteOutcome> {
        for file in [&self._entries, &self._staging] {
            native::verify_private(file, false, true)?;
        }
        native::verify_private(self._pins.last().unwrap(), true, true)?;
        let commit = match native::erase_open(&self.root.join("entries").join(id), false, true) {
            Ok(file) => file,
            Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(DeleteOutcome::Absent),
            Err(e) => return Err(e),
        };
        let (_, bytes) = read_handle(commit.try_clone()?, 1)?;
        let dead = match bytes.as_slice() {
            [] => false,
            [_] => true,
            _ => return Err(invalid("invalid commit state")),
        };
        match self.erase_transaction(id, &commit, dead, policy, checkpoint, sync) {
            Err(_) if dead => Ok(DeleteOutcome::Deferred),
            result => result,
        }
    }
    fn erase_transaction(
        &self,
        id: &str,
        commit: &File,
        dead: bool,
        policy: Option<&RetentionPolicy>,
        checkpoint: &mut impl FnMut(&str) -> io::Result<()>,
        sync: &mut impl FnMut(&File) -> io::Result<()>,
    ) -> io::Result<DeleteOutcome> {
        let path = self.root.join("staging").join(id);
        let directory = match native::erase_open(&path, true, false) {
            Ok(file) => Some(file),
            Err(e) if dead && e.kind() == io::ErrorKind::NotFound => None,
            Err(e) => return Err(e),
        };
        let mut leaves = Vec::new();
        if directory.is_some() {
            let names = purge_names(&path)?;
            if !dead && names.len() != 3 {
                return Err(invalid("incomplete live transaction"));
            }
            for name in &names {
                leaves.push((
                    name.clone(),
                    native::erase_open(&path.join(name), false, false)?,
                ));
            }
            if !dead {
                let load = |name: &str, max| -> io::Result<Vec<u8>> {
                    read_handle(
                        leaves
                            .iter()
                            .find(|(n, _)| n == name)
                            .unwrap()
                            .1
                            .try_clone()?,
                        max,
                    )
                    .map(|(_, b)| b)
                };
                let verified = self.decode_contents(
                    id,
                    load("record.json", MAX_RECORD_BYTES)?,
                    load("original.png", MAX_ORIGINAL_BYTES)?,
                    load("thumbnail.png", MAX_THUMBNAIL_BYTES)?,
                )?;
                if policy.is_some_and(|p| {
                    p.evaluate(TimestampInput::UnixMillis(
                        verified.record.captured_at as i128,
                    )) != RetentionDecision::Expired
                }) {
                    return Ok(DeleteOutcome::Kept);
                }
            }
            // Recheck exact known subset while every attested handle is retained.
            if purge_names(&path)? != names {
                return Err(invalid("namespace changed"));
            }
        }
        checkpoint("before_tombstone")?;
        if directory.is_some() {
            let retained: Vec<String> = leaves.iter().map(|(name, _)| name.clone()).collect();
            if purge_names(&path)? != retained {
                return Err(invalid("namespace changed before tombstone"));
            }
        }
        if !dead {
            native::tombstone(commit)?;
        }
        // Nothing after this point can turn a logically successful delete into
        // Err. Preserve marker on every partial failure, including directory IO.
        let physical = (|| -> io::Result<()> {
            // EOF may already be visible if sync fails: never roll back to live
            // or report Erased. Retry must sync even an existing tombstone.
            checkpoint("before_tombstone_sync")?;
            sync(commit)?;
            checkpoint("tombstone")?;
            if directory.is_some() {
                let retained: Vec<String> = leaves.iter().map(|(name, _)| name.clone()).collect();
                if purge_names(&path)? != retained {
                    return Err(invalid("namespace changed after tombstone"));
                }
            }
            for (name, file) in leaves {
                native::dispose(&file)?;
                drop(file);
                checkpoint(&name)?;
            }
            if let Some(directory) = directory {
                if !purge_names(&path)?.is_empty() {
                    return Err(invalid("remaining entry"));
                }
                native::dispose(&directory)?;
                drop(directory);
                // A compatible external directory reader may keep disposition
                // pending. Keep the tombstone/slot until its name is truly gone.
                match fs::symlink_metadata(&path) {
                    Err(e) if e.kind() == io::ErrorKind::NotFound => {}
                    _ => return Err(invalid("directory disposition still pending")),
                }
                checkpoint("directory")?;
            }
            checkpoint("before_marker")?;
            native::dispose(commit)
        })();
        Ok(if physical.is_ok() {
            DeleteOutcome::Erased
        } else {
            DeleteOutcome::Deferred
        })
    }
}
fn purge_names(path: &Path) -> io::Result<Vec<String>> {
    let mut names = Vec::new();
    for entry in fs::read_dir(path)? {
        let name = entry?
            .file_name()
            .into_string()
            .map_err(|_| invalid("unknown purge name"))?;
        if !matches!(
            name.as_str(),
            "record.json" | "original.png" | "thumbnail.png"
        ) || names.len() == 3
        {
            return Err(invalid("unexpected purge entry"));
        }
        names.push(name);
    }
    names.sort();
    Ok(names)
}
