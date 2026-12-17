//! Standalone Windows history store; intentionally not registered with Tauri.
//!
//! Only explicit, fresh, drive-absolute roots are created. No fallback, automatic purge,
//! project paths, migrations, or recursive cleanup. Directory handles from the
//! drive root through every IO parent deny FILE_SHARE_DELETE for their lifetime.
//! Leaves are opened no-follow, deny write/delete sharing, and reject reparse
//! points and multiple hard links. Payloads remain in staging/<id>; publication
//! is exclusive creation of the empty entries/<id> commit marker. EOF 1 is a
//! logical tombstone, kept until handle-only erasure completes. No directory
//! rename is required, so every directory pin denies BOTH write and delete
//! sharing without a temporary unsafe unlock. A marker resolves only its same
//! canonical ID in staging, never any path supplied by JSON.
//!
//! This is error/ordinary-concurrency confinement, NOT a same-account adversary
//! boundary, encryption, secure erasure, or a power-loss durability guarantee.
//! Root creation supplies a protected current-process-TokenUser-only DACL in
//! the initial NT security descriptor; descendants inherit it. Reopen verifies
//! owner/DACL via retained no-follow handles, never repairs permissions. This
//! does not stop privileged backup/takeover, nor a same-account ACL editor.
//! Non-Windows builds fail closed. Failed transactions are preserved, invisible.

use crate::history_policy::{validate_id, validate_record, RecordInput, TimestampInput};
use serde::{Deserialize, Serialize};
use std::{
    fs::{self, File, OpenOptions},
    io::{self, Read, Write},
    path::{Component, Path, PathBuf},
};

#[path = "history_purge.rs"]
mod purge;
pub use purge::{DeleteOutcome, PurgeCursor, PurgePage};

pub const MAX_ORIGINAL_BYTES: usize = 8 * 1024 * 1024;
pub const MAX_THUMBNAIL_BYTES: usize = 1024 * 1024;
pub const MAX_RECORD_BYTES: usize = 4096;
// Non-destructive admission: EVERY transaction, even incomplete/unpublished,
// consumes one slot. Reserve its worst-case four staging nodes plus one commit
// before creating the directory. A failed add never releases its slot.
pub const MAX_TRANSACTIONS: usize = 512;
pub const MAX_SCAN: usize = MAX_TRANSACTIONS;
const MAX_AUDIT_NODES: usize = 3 + 5 * MAX_TRANSACTIONS;
pub const MAX_LIST: usize = 32;
const MAX_PIXELS: u64 = 16 * 1024 * 1024;

fn invalid(message: &'static str) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, message)
}
fn id_ok(id: &str) -> io::Result<()> {
    validate_id(id).map_err(|_| invalid("noncanonical id"))
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
struct Marker {
    version: u32,
    store_id: String,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct Record {
    pub version: u32,
    pub store_id: String,
    pub entry_id: String,
    pub captured_at: i64,
    pub mode: String,
    pub width: u32,
    pub height: u32,
    pub thumbnail_width: u32,
    pub thumbnail_height: u32,
    pub original_bytes: u64,
    pub thumbnail_bytes: u64,
}
#[derive(Debug)]
pub struct Entry {
    pub record: Record,
    pub original: Vec<u8>,
    pub thumbnail: Vec<u8>,
}

/// Opaque, bounded snapshot of committed IDs. No serialized/path authority;
/// additions after the first page are excluded, even if their IDs sort earlier.
#[derive(Debug)]
pub struct ListCursor {
    store_id: String,
    ids: Vec<String>,
    offset: usize,
}
#[derive(Debug)]
pub struct Page {
    pub records: Vec<Record>,
    pub next: Option<ListCursor>,
}

pub struct Store {
    root: PathBuf,
    store_id: String,
    // Retain ancestors AND marker, including through all failure paths in IO.
    _pins: Vec<File>,
    _marker: File,
    _entries: File,
    _staging: File,
    // Serializes this Store's mutations; separate Store opens are excluded by
    // the marker's sharing mode. Read/list use the same lock for snapshots.
    gate: std::sync::Mutex<()>,
}

impl Store {
    /// Diagnostic observation from the retained root HANDLE, never self.root.
    /// Bancs de test seulement (témoin de racine, passation d'historique).
    #[cfg(all(windows, any(test, feature = "qa")))]
    pub(crate) fn diagnostic_root(&self) -> io::Result<(String, u32, u64)> {
        native::diagnostic_root(
            self._pins
                .last()
                .ok_or_else(|| invalid("missing root pin"))?,
        )
    }
    pub fn create_new(root: &Path) -> io::Result<Self> {
        let mut pins = pin_ancestors(root)?;
        // FILE_CREATE relative to the pinned parent returns the newly created
        // directory handle atomically: no create_dir -> open replacement gap.
        let root_pin = native::create_private_root(
            pins.last().ok_or_else(|| invalid("missing parent pin"))?,
            root.file_name().unwrap(),
            false,
        )?;
        pins.push(root_pin);
        let store_id = native::random_id()?;
        let mut marker = native::create_file(&root.join("store.json"))?;
        let json = serde_json::to_vec(&Marker {
            version: 1,
            store_id: store_id.clone(),
        })?;
        marker.write_all(&json)?;
        marker.sync_all()?;
        let root_pin = pins.last().unwrap();
        let entries = native::create_directory(root_pin, std::ffi::OsStr::new("entries"), false)?;
        let staging = native::create_directory(root_pin, std::ffi::OsStr::new("staging"), false)?;
        exact_names(root, &["store.json", "entries", "staging"])?;
        Ok(Self {
            root: root.to_owned(),
            store_id,
            _pins: pins,
            _marker: marker,
            _entries: entries,
            _staging: staging,
            gate: std::sync::Mutex::new(()),
        })
    }
    pub fn open(root: &Path) -> io::Result<Self> {
        let mut pins = pin_ancestors(root)?;
        pins.push(native::directory(root, false)?);
        native::verify_private(pins.last().unwrap(), true, true)?;
        let (marker, bytes) = read_handle(
            native::lock_file(&root.join("store.json"))?,
            MAX_RECORD_BYTES,
        )?;
        let value: Marker = serde_json::from_slice(&bytes)?;
        if value.version != 1 {
            return Err(invalid("unsupported store version"));
        }
        id_ok(&value.store_id)?;
        let entries = native::directory(&root.join("entries"), false)?;
        let staging = native::directory(&root.join("staging"), false)?;
        native::verify_private(&entries, false, true)?;
        native::verify_private(&staging, false, true)?;
        // Bound both namespace scans before ACL traversal; the node budget is
        // derived from admission, not an unrelated lower reopen threshold.
        occupied_slots(root)?;
        native::audit_private_descendants(root)?;
        exact_names(root, &["store.json", "entries", "staging"])?;
        Ok(Self {
            root: root.to_owned(),
            store_id: value.store_id,
            _pins: pins,
            _marker: marker,
            _entries: entries,
            _staging: staging,
            gate: std::sync::Mutex::new(()),
        })
    }
    pub fn add(
        &self,
        captured_at: i64,
        mode: &str,
        original: &[u8],
        thumbnail: &[u8],
    ) -> io::Result<String> {
        self.add_inner(captured_at, mode, original, thumbnail, |_| Ok(()))
    }
    #[cfg(test)]
    pub(crate) fn add_with_checkpoint(
        &self,
        captured_at: i64,
        mode: &str,
        original: &[u8],
        thumbnail: &[u8],
        checkpoint: impl FnMut(&str) -> io::Result<()>,
    ) -> io::Result<String> {
        self.add_inner(captured_at, mode, original, thumbnail, checkpoint)
    }
    fn add_inner(
        &self,
        captured_at: i64,
        mode: &str,
        original: &[u8],
        thumbnail: &[u8],
        mut checkpoint: impl FnMut(&str) -> io::Result<()>,
    ) -> io::Result<String> {
        let _guard = self.gate.lock().map_err(|_| invalid("poisoned store"))?;
        if captured_at < 0 || !matches!(mode, "area" | "window" | "screen" | "timer" | "scroll") {
            return Err(invalid("invalid capture metadata"));
        }
        let (width, height) = validate_png(original, MAX_ORIGINAL_BYTES)?;
        let (thumbnail_width, thumbnail_height) = validate_png(thumbnail, MAX_THUMBNAIL_BYTES)?;
        // Under the same writer gate as creation. Count physical transaction
        // names (not successful commits), including every preserved failure.
        // These checks and the full error perform no writes, including at full.
        // Union includes marker-only tombstones after directory erasure.
        // A slot is released only once BOTH namespaces have lost its ID.
        if occupied_slots(&self.root)? == MAX_TRANSACTIONS {
            return Err(io::Error::new(
                io::ErrorKind::StorageFull,
                "history capacity: transactions preserved",
            ));
        }
        let id = native::random_id()?;
        let source = self.root.join("staging").join(&id);
        let _transaction =
            native::create_directory(&self._staging, std::ffi::OsStr::new(&id), false)?;
        checkpoint("created")?;
        write_new(&source.join("original.png"), original)?;
        checkpoint("original")?;
        write_new(&source.join("thumbnail.png"), thumbnail)?;
        checkpoint("thumbnail")?;
        let record = Record {
            version: 1,
            store_id: self.store_id.clone(),
            entry_id: id.clone(),
            captured_at,
            mode: mode.to_owned(),
            width,
            height,
            thumbnail_width,
            thumbnail_height,
            original_bytes: original.len() as u64,
            thumbnail_bytes: thumbnail.len() as u64,
        };
        let json = serde_json::to_vec(&record)?;
        write_new(&source.join("record.json"), &json)?;
        checkpoint("record")?;
        // Retain all attested leaf handles across validation and publication:
        // no validate -> close -> mutate gap at the commit boundary.
        let _payload_pins: Vec<File> = ["record.json", "original.png", "thumbnail.png"]
            .iter()
            .map(|name| native::read_file(&source.join(name)))
            .collect::<io::Result<_>>()?;
        // Verify bytes and structure while the same transaction handle is pinned.
        let verified = self.read_contents(&source, &id)?;
        if verified.original != original || verified.thumbnail != thumbnail {
            return Err(invalid("transaction readback mismatch"));
        }
        checkpoint("before_publish")?;
        // Atomic visibility point: exclusive creation of a zero-byte file.
        // Data files were fully written, synced, validated and read back first.
        // No rename may reopen a parent for writing behind a deny-write pin.
        let _commit = native::create_file(&self.root.join("entries").join(&id))?;
        // No fallible work after this linearization point: success must not turn
        // a committed entry into an ambiguous retryable IO failure.
        Ok(id)
    }
    /// Bounded snapshot, sorted by opaque ID. Exceeding scan bounds is an error,
    /// never a misleading empty/partial listing. All scanned entries validated.
    /// Bancs de test seulement : aucun appelant dans l'application.
    #[cfg(any(test, feature = "qa"))]
    pub fn list(&self, limit: usize) -> io::Result<Vec<Record>> {
        if limit == 0 || limit > MAX_LIST {
            return Err(invalid("list limit"));
        }
        let _guard = self.gate.lock().map_err(|_| invalid("poisoned store"))?;
        let ids = scan_ids(&self.root.join("entries"))?;
        let mut records = Vec::new();
        for id in ids {
            if let Some(entry) = self.read_visible(&id)? {
                if records.len() < limit {
                    records.push(entry.record);
                }
            }
        }
        Ok(records)
    }
    /// First page scans/sorts at most MAX_TRANSACTIONS names. Subsequent pages
    /// do no namespace scan. Each call validates/decodes only its <= MAX_LIST
    /// entries, one at a time, with existing no-follow and size checks.
    /// Success certifies this page, NOT unseen payloads. A bad entry is an
    /// error on its page, never skipped; next=None is the sole completion flag.
    /// The legacy list() keeps its stronger whole-store validation contract.
    pub fn list_page(&self, limit: usize, cursor: Option<ListCursor>) -> io::Result<Page> {
        if limit == 0 || limit > MAX_LIST {
            return Err(invalid("list limit"));
        }
        let _guard = self.gate.lock().map_err(|_| invalid("poisoned store"))?;
        let mut cursor = match cursor {
            Some(cursor) => cursor,
            None => ListCursor {
                store_id: self.store_id.clone(),
                ids: scan_ids(&self.root.join("entries"))?,
                offset: 0,
            },
        };
        if cursor.store_id != self.store_id {
            return Err(invalid("foreign list cursor"));
        }
        let end = (cursor.offset + limit).min(cursor.ids.len());
        let mut records = Vec::with_capacity(end - cursor.offset);
        for id in &cursor.ids[cursor.offset..end] {
            if let Some(entry) = self.read_visible(id)? {
                records.push(entry.record);
            }
        }
        cursor.offset = end;
        let next = if end < cursor.ids.len() {
            Some(cursor)
        } else {
            None
        };
        Ok(Page { records, next })
    }

    pub fn read(&self, id: &str) -> io::Result<Entry> {
        id_ok(id)?; // Before IO: no path normalization/repair.
        let _guard = self.gate.lock().map_err(|_| invalid("poisoned store"))?;
        self.read_committed(id)
    }
    fn read_committed(&self, id: &str) -> io::Result<Entry> {
        self.read_visible(id)?
            .ok_or_else(|| io::Error::new(io::ErrorKind::NotFound, "entry absent"))
    }
    fn read_visible(&self, id: &str) -> io::Result<Option<Entry>> {
        let (_commit_pin, bytes) = match read_file(&self.root.join("entries").join(id), 1) {
            Ok(value) => value,
            Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(None),
            Err(e) => return Err(e),
        };
        native::verify_private(&_commit_pin, false, false)?;
        match bytes.as_slice() {
            [_] => Ok(None),
            [] => self
                .read_at(&self.root.join("staging").join(id), id)
                .map(Some),
            _ => Err(invalid("invalid commit marker")),
        }
    }
    fn read_at(&self, path: &Path, id: &str) -> io::Result<Entry> {
        let _directory = native::directory(path, false)?;
        self.read_contents(path, id)
    }
    // Caller retains the attested directory handle through this entire call.
    fn read_contents(&self, path: &Path, id: &str) -> io::Result<Entry> {
        exact_names(path, &["record.json", "original.png", "thumbnail.png"])?;
        let (_record_pin, json) = read_file(&path.join("record.json"), MAX_RECORD_BYTES)?;
        let (_original_pin, original) = read_file(&path.join("original.png"), MAX_ORIGINAL_BYTES)?;
        let (_thumbnail_pin, thumbnail) =
            read_file(&path.join("thumbnail.png"), MAX_THUMBNAIL_BYTES)?;
        self.decode_contents(id, json, original, thumbnail)
    }
    fn decode_contents(
        &self,
        id: &str,
        json: Vec<u8>,
        original: Vec<u8>,
        thumbnail: Vec<u8>,
    ) -> io::Result<Entry> {
        let record: Record = serde_json::from_slice(&json)?;
        validate_record(
            &self.store_id,
            id,
            RecordInput {
                version: record.version,
                store_id: &record.store_id,
                entry_id: &record.entry_id,
                captured_at: TimestampInput::UnixMillis(record.captured_at as i128),
            },
        )
        .map_err(|_| invalid("invalid record envelope"))?;
        if !matches!(record.mode.as_str(), "area" | "window" | "screen" | "timer" | "scroll") {
            return Err(invalid("invalid mode"));
        }
        if original.len() as u64 != record.original_bytes
            || thumbnail.len() as u64 != record.thumbnail_bytes
        {
            return Err(invalid("asset length mismatch"));
        }
        if validate_png(&original, MAX_ORIGINAL_BYTES)? != (record.width, record.height)
            || validate_png(&thumbnail, MAX_THUMBNAIL_BYTES)?
                != (record.thumbnail_width, record.thumbnail_height)
        {
            return Err(invalid("asset dimensions mismatch"));
        }
        Ok(Entry {
            record,
            original,
            thumbnail,
        })
    }
}

fn occupied_slots(root: &Path) -> io::Result<usize> {
    let mut ids = scan_ids(&root.join("staging"))?;
    ids.extend(scan_ids(&root.join("entries"))?);
    ids.sort_unstable();
    ids.dedup();
    if ids.len() > MAX_TRANSACTIONS {
        return Err(invalid("slot union limit"));
    }
    Ok(ids.len())
}

fn scan_ids(path: &Path) -> io::Result<Vec<String>> {
    let mut ids = Vec::new();
    for item in fs::read_dir(path)? {
        let name = item?
            .file_name()
            .into_string()
            .map_err(|_| invalid("non-UTF8 entry"))?;
        id_ok(&name)?;
        if ids.len() == MAX_SCAN {
            return Err(invalid("scan limit"));
        }
        ids.push(name);
    }
    ids.sort_unstable();
    Ok(ids)
}

fn write_new(path: &Path, bytes: &[u8]) -> io::Result<()> {
    let mut file = native::create_file(path)?;
    file.write_all(bytes)?;
    file.sync_all()
}
fn read_file(path: &Path, max: usize) -> io::Result<(File, Vec<u8>)> {
    read_handle(native::read_file(path)?, max)
}
fn read_handle(mut file: File, max: usize) -> io::Result<(File, Vec<u8>)> {
    if file.metadata()?.len() > max as u64 {
        return Err(invalid("file size limit"));
    }
    let mut bytes = Vec::new();
    Read::by_ref(&mut file)
        .take(max as u64 + 1)
        .read_to_end(&mut bytes)?;
    if bytes.len() > max {
        return Err(invalid("file size limit"));
    }
    Ok((file, bytes))
}
fn exact_names(path: &Path, expected: &[&str]) -> io::Result<()> {
    let mut count = 0;
    for item in fs::read_dir(path)? {
        let name = item?.file_name();
        if !expected.iter().any(|value| name == *value) {
            return Err(invalid("unexpected entry"));
        }
        count += 1;
        if count > expected.len() {
            return Err(invalid("unexpected entry count"));
        }
    }
    if count != expected.len() {
        return Err(invalid("missing entry"));
    }
    Ok(())
}
fn validate_png(bytes: &[u8], max: usize) -> io::Result<(u32, u32)> {
    if bytes.len() > max {
        return Err(invalid("PNG byte limit"));
    }
    let mut decoder = png::Decoder::new(std::io::Cursor::new(bytes));
    decoder.set_limits(png::Limits {
        bytes: (MAX_PIXELS * 8) as usize,
    });
    let mut reader = decoder.read_info().map_err(|_| invalid("PNG header"))?;
    let info = reader.info();
    let dimensions = (info.width, info.height);
    if info.width == 0
        || info.height == 0
        || info.width > 8192
        || info.height > 8192
        || u64::from(info.width) * u64::from(info.height) > MAX_PIXELS
        || info.animation_control.is_some()
    {
        return Err(invalid("PNG dimensions/animation"));
    }
    let mut output = vec![0; reader.output_buffer_size()];
    reader
        .next_frame(&mut output)
        .map_err(|_| invalid("PNG pixels"))?;
    reader.finish().map_err(|_| invalid("PNG end"))?;
    Ok(dimensions)
}
fn pin_ancestors(path: &Path) -> io::Result<Vec<File>> {
    // Reject Win32 DOS aliases lexically, BEFORE any IO. Components() alone
    // hides interior `.`; Win32 also strips trailing spaces/dots.
    let text = path.to_str().ok_or_else(|| invalid("non-UTF8 root"))?;
    for part in text.split(['\\', '/']).skip(1).filter(|p| !p.is_empty()) {
        let stem = part.split('.').next().unwrap_or("").to_ascii_uppercase();
        let reserved = matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL")
            || ((stem.starts_with("COM") || stem.starts_with("LPT"))
                && stem.len() == 4
                && matches!(stem.as_bytes()[3], b'1'..=b'9'));
        if !part.is_ascii()
            || part == "."
            || part == ".."
            || part.ends_with(['.', ' '])
            || part.bytes().any(|b| b < 32 || b"<>:\"|?*".contains(&b))
            || reserved
        {
            return Err(invalid("DOS alias or unsupported root component"));
        }
    }
    if !path.is_absolute() || path.file_name().is_none() {
        return Err(invalid("absolute fresh root required"));
    }
    let mut components = path.components();
    match components.next() {
        Some(Component::Prefix(prefix)) if matches!(prefix.kind(), std::path::Prefix::Disk(_)) => {}
        _ => return Err(invalid("only local drive paths supported")),
    }
    if !matches!(components.next(), Some(Component::RootDir))
        || components.any(|item| !matches!(item, Component::Normal(_)))
    {
        return Err(invalid("noncanonical root"));
    }
    let mut ancestors: Vec<_> = path
        .parent()
        .ok_or_else(|| invalid("missing parent"))?
        .ancestors()
        .collect();
    ancestors.reverse();
    let mut pins = Vec::new();
    for parent in ancestors {
        pins.push(native::directory(parent, false)?);
    }
    Ok(pins)
}

#[cfg(windows)]
mod native {
    use super::*;
    use std::{
        ffi::c_void,
        os::windows::{
            ffi::OsStrExt,
            fs::{MetadataExt, OpenOptionsExt},
            io::{AsRawHandle, FromRawHandle},
        },
    };
    const REPARSE: u32 = 0x400;
    const FLAGS: u32 = 0x00200000 | 0x02000000; // OPEN_REPARSE_POINT | BACKUP_SEMANTICS
    #[repr(C)]
    #[derive(Default)]
    struct FileInfo {
        attributes: u32,
        created: [u32; 2],
        accessed: [u32; 2],
        written: [u32; 2],
        volume: u32,
        size_high: u32,
        size_low: u32,
        links: u32,
        index_high: u32,
        index_low: u32,
    }
    #[link(name = "kernel32")]
    extern "system" {
        fn GetFileInformationByHandle(file: *mut c_void, info: *mut FileInfo) -> i32;
        #[cfg(any(test, feature = "qa"))]
        fn GetFinalPathNameByHandleW(
            file: *mut c_void,
            text: *mut u16,
            size: u32,
            flags: u32,
        ) -> u32;
    }
    // Signature/flags verified in cached windows-0.61.3 FileSystem bindings.
    #[cfg(any(test, feature = "qa"))]
    pub(super) fn diagnostic_root(file: &File) -> io::Result<(String, u32, u64)> {
        attest(file, true)?;
        let mut text = vec![0u16; 32768];
        let n = unsafe {
            GetFinalPathNameByHandleW(
                file.as_raw_handle(),
                text.as_mut_ptr(),
                text.len() as u32,
                0,
            )
        };
        if n == 0 {
            return Err(io::Error::last_os_error());
        }
        if n as usize >= text.len() {
            return Err(invalid("root witness path too long"));
        }
        let path =
            String::from_utf16(&text[..n as usize]).map_err(|_| invalid("invalid root UTF16"))?;
        let mut info = FileInfo::default();
        if unsafe { GetFileInformationByHandle(file.as_raw_handle(), &mut info) } == 0 {
            return Err(io::Error::last_os_error());
        }
        Ok((
            path,
            info.volume,
            ((info.index_high as u64) << 32) | info.index_low as u64,
        ))
    }
    #[link(name = "bcrypt")]
    extern "system" {
        fn BCryptGenRandom(algorithm: *mut c_void, bytes: *mut u8, count: u32, flags: u32) -> i32;
    }
    fn attest(file: &File, directory: bool) -> io::Result<()> {
        let meta = file.metadata()?;
        if meta.file_attributes() & REPARSE != 0
            || meta.is_dir() != directory
            || (!directory && !meta.is_file())
        {
            return Err(invalid("reparse point or wrong object type"));
        }
        let mut info = FileInfo::default();
        if unsafe { GetFileInformationByHandle(file.as_raw_handle(), &mut info) } == 0 {
            return Err(io::Error::last_os_error());
        }
        if !directory && info.links != 1 {
            return Err(invalid("multiple hard links"));
        }
        Ok(())
    }
    // ABI declarations checked against cached winapi 0.3.9 (aclapi, sddl,
    // securitybaseapi, processthreadsapi). No new crate or online resolution.
    #[link(name = "advapi32")]
    extern "system" {
        fn OpenProcessToken(process: *mut c_void, access: u32, token: *mut *mut c_void) -> i32;
        fn GetTokenInformation(
            token: *mut c_void,
            class: u32,
            buffer: *mut c_void,
            size: u32,
            needed: *mut u32,
        ) -> i32;
        fn ConvertSidToStringSidW(sid: *mut c_void, text: *mut *mut u16) -> i32;
        fn ConvertStringSecurityDescriptorToSecurityDescriptorW(
            text: *const u16,
            revision: u32,
            sd: *mut *mut c_void,
            size: *mut u32,
        ) -> i32;
        fn GetSecurityInfo(
            handle: *mut c_void,
            kind: u32,
            info: u32,
            owner: *mut *mut c_void,
            group: *mut *mut c_void,
            dacl: *mut *mut c_void,
            sacl: *mut *mut c_void,
            sd: *mut *mut c_void,
        ) -> u32;
        fn GetSecurityDescriptorControl(
            sd: *mut c_void,
            control: *mut u16,
            revision: *mut u32,
        ) -> i32;
        fn GetAclInformation(acl: *mut c_void, info: *mut c_void, size: u32, class: u32) -> i32;
        fn GetAce(acl: *mut c_void, index: u32, ace: *mut *mut c_void) -> i32;
        fn IsValidSid(sid: *mut c_void) -> i32;
        fn GetLengthSid(sid: *mut c_void) -> u32;
    }
    #[link(name = "kernel32")]
    extern "system" {
        fn GetCurrentProcess() -> *mut c_void;
        fn CloseHandle(handle: *mut c_void) -> i32;
        fn LocalFree(memory: *mut c_void) -> *mut c_void;
    }
    struct Local(*mut c_void);
    impl Drop for Local {
        fn drop(&mut self) {
            unsafe {
                LocalFree(self.0);
            }
        }
    }
    fn sid_text(sid: *mut c_void) -> io::Result<String> {
        if sid.is_null() || unsafe { IsValidSid(sid) } == 0 {
            return Err(invalid("unknown ACL SID"));
        }
        let mut text = std::ptr::null_mut();
        if unsafe { ConvertSidToStringSidW(sid, &mut text) } == 0 {
            return Err(io::Error::last_os_error());
        }
        let _memory = Local(text.cast());
        let mut length = 0;
        unsafe {
            while *text.add(length) != 0 {
                length += 1;
            }
            String::from_utf16(std::slice::from_raw_parts(text, length))
                .map_err(|_| invalid("invalid SID string"))
        }
    }
    fn current_sid() -> io::Result<String> {
        let mut token = std::ptr::null_mut();
        if unsafe { OpenProcessToken(GetCurrentProcess(), 8, &mut token) } == 0 {
            return Err(io::Error::last_os_error());
        }
        struct Token(*mut c_void);
        impl Drop for Token {
            fn drop(&mut self) {
                unsafe {
                    CloseHandle(self.0);
                }
            }
        }
        let _token = Token(token);
        let mut needed = 0;
        unsafe {
            GetTokenInformation(token, 1, std::ptr::null_mut(), 0, &mut needed);
        }
        if needed == 0 || needed > 65536 {
            return Err(invalid("token user size"));
        }
        // usize allocation preserves TOKEN_USER's pointer alignment.
        let mut buffer = vec![0usize; (needed as usize).div_ceil(std::mem::size_of::<usize>())];
        if unsafe { GetTokenInformation(token, 1, buffer.as_mut_ptr().cast(), needed, &mut needed) }
            == 0
        {
            return Err(io::Error::last_os_error());
        }
        sid_text(unsafe { *(buffer.as_ptr().cast::<*mut c_void>()) })
    }
    fn private_descriptor() -> io::Result<Local> {
        let sid = current_sid()?;
        // Exactly the process TokenUser, NOT a localized name, owner alias,
        // Administrators or SYSTEM. P blocks parent grants; OI/CI propagate.
        let sddl: Vec<u16> = format!("O:{sid}D:P(A;OICI;FA;;;{sid})")
            .encode_utf16()
            .chain(Some(0))
            .collect();
        let mut sd = std::ptr::null_mut();
        if unsafe {
            ConvertStringSecurityDescriptorToSecurityDescriptorW(
                sddl.as_ptr(),
                1,
                &mut sd,
                std::ptr::null_mut(),
            )
        } == 0
        {
            return Err(io::Error::last_os_error());
        }
        Ok(Local(sd))
    }
    pub fn verify_private(file: &File, root: bool, directory: bool) -> io::Result<()> {
        let mut owner = std::ptr::null_mut();
        let mut dacl = std::ptr::null_mut();
        let mut sd = std::ptr::null_mut();
        let status = unsafe {
            GetSecurityInfo(
                file.as_raw_handle(),
                1,
                5,
                &mut owner,
                std::ptr::null_mut(),
                &mut dacl,
                std::ptr::null_mut(),
                &mut sd,
            )
        };
        let _memory = Local(sd);
        if status != 0 {
            return Err(io::Error::from_raw_os_error(status as i32));
        }
        let mut control = 0;
        let mut revision = 0;
        if unsafe { GetSecurityDescriptorControl(sd, &mut control, &mut revision) } == 0 {
            return Err(io::Error::last_os_error());
        }
        if dacl.is_null()
            || control & 4 == 0
            || (control & 0x1000 != 0) != root
            || sid_text(owner)? != current_sid()?
        {
            return Err(invalid("unknown or unprotected private ACL/owner"));
        }
        #[repr(C)]
        struct AclSize {
            count: u32,
            used: u32,
            free: u32,
        }
        let mut size = AclSize {
            count: 0,
            used: 0,
            free: 0,
        };
        if unsafe {
            GetAclInformation(
                dacl,
                (&mut size as *mut AclSize).cast(),
                std::mem::size_of::<AclSize>() as u32,
                2,
            )
        } == 0
        {
            return Err(io::Error::last_os_error());
        }
        if size.count != 1 {
            return Err(invalid("private ACL must contain exactly one ACE"));
        }
        let mut ace = std::ptr::null_mut();
        if unsafe { GetAce(dacl, 0, &mut ace) } == 0 {
            return Err(io::Error::last_os_error());
        }
        #[repr(C)]
        struct Allowed {
            kind: u8,
            flags: u8,
            size: u16,
            mask: u32,
        }
        let header = unsafe { &*ace.cast::<Allowed>() };
        let flags = if directory { 3 } else { 0 } | if root { 0 } else { 16 };
        if header.kind != 0 || header.flags != flags || header.mask != 0x1f01ff || header.size < 16
        {
            return Err(invalid("unknown or broadened private ACE"));
        }
        let sid = unsafe { ace.cast::<u8>().add(8).cast::<c_void>() };
        if unsafe { IsValidSid(sid) } == 0
            || unsafe { GetLengthSid(sid) } > u32::from(header.size) - 8
            || sid_text(sid)? != current_sid()?
        {
            return Err(invalid("private ACE is not current user only"));
        }
        Ok(())
    }
    pub fn create_private_root(
        parent: &File,
        name: &std::ffi::OsStr,
        rename: bool,
    ) -> io::Result<File> {
        let sd = private_descriptor()?;
        let file = create_directory_inner(parent, name, rename, sd.0)?;
        verify_private(&file, true, true)?;
        Ok(file)
    }
    pub fn create_directory(
        parent: &File,
        name: &std::ffi::OsStr,
        rename: bool,
    ) -> io::Result<File> {
        let file = create_directory_inner(parent, name, rename, std::ptr::null_mut())?;
        verify_private(&file, false, true)?;
        Ok(file)
    }
    /// NT FILE_CREATE, relative to a retained parent, gives exclusive creation
    /// and the pin in one kernel operation (Win32 CreateDirectory cannot).
    fn create_directory_inner(
        parent: &File,
        name: &std::ffi::OsStr,
        rename: bool,
        security: *mut c_void,
    ) -> io::Result<File> {
        #[repr(C)]
        struct UnicodeString {
            length: u16,
            maximum: u16,
            buffer: *const u16,
        }
        #[repr(C)]
        struct ObjectAttributes {
            length: u32,
            root: *mut c_void,
            name: *const UnicodeString,
            attributes: u32,
            security: *mut c_void,
            qos: *mut c_void,
        }
        #[repr(C)]
        struct IoStatus {
            status: usize,
            information: usize,
        }
        #[link(name = "ntdll")]
        extern "system" {
            fn NtCreateFile(
                handle: *mut *mut c_void,
                access: u32,
                attributes: *const ObjectAttributes,
                status: *mut IoStatus,
                allocation: *const i64,
                file_attributes: u32,
                share: u32,
                disposition: u32,
                options: u32,
                ea: *const c_void,
                ea_length: u32,
            ) -> i32;
            fn RtlNtStatusToDosError(status: i32) -> u32;
        }
        let chars: Vec<u16> = name.encode_wide().collect();
        if chars.is_empty()
            || chars.len() > 255
            || chars.iter().any(|c| matches!(*c, 0 | 47 | 92 | 58))
        {
            return Err(invalid("invalid directory leaf"));
        }
        let unicode = UnicodeString {
            length: (chars.len() * 2) as u16,
            maximum: (chars.len() * 2) as u16,
            buffer: chars.as_ptr(),
        };
        let attributes = ObjectAttributes {
            length: std::mem::size_of::<ObjectAttributes>() as u32,
            root: parent.as_raw_handle(),
            name: &unicode,
            attributes: 0x40,
            security,
            qos: std::ptr::null_mut(),
        };
        let mut status = IoStatus {
            status: 0,
            information: 0,
        };
        let mut handle = std::ptr::null_mut();
        // LIST_DIRECTORY | READ_ATTRIBUTES | SYNCHRONIZE [| DELETE], sharing
        // READ only (deny write/delete), FILE_CREATE,
        // DIRECTORY|SYNCHRONOUS_NONALERT|OPEN_REPARSE.
        let result = unsafe {
            NtCreateFile(
                &mut handle,
                0x120081 | if rename { 0x10000 } else { 0 },
                &attributes,
                &mut status,
                std::ptr::null(),
                0x10,
                1,
                2,
                0x200021,
                std::ptr::null(),
                0,
            )
        };
        if result < 0 {
            return Err(io::Error::from_raw_os_error(
                unsafe { RtlNtStatusToDosError(result) } as i32,
            ));
        }
        // On NT success the handle is owned exactly once by File, including
        // attestation failure; all input buffers outlive the synchronous call.
        let file = unsafe { File::from_raw_handle(handle) };
        attest(&file, true)?;
        Ok(file)
    }
    pub fn directory(path: &Path, rename: bool) -> io::Result<File> {
        let file = OpenOptions::new()
            .access_mode(0x20081 | if rename { 0x10000 } else { 0 })
            .share_mode(1)
            .custom_flags(FLAGS)
            .open(path)?;
        attest(&file, true)?;
        Ok(file)
    }
    pub fn create_file(path: &Path) -> io::Result<File> {
        let file = OpenOptions::new()
            .write(true)
            .read(true)
            .create_new(true)
            .share_mode(0)
            .custom_flags(FLAGS)
            .open(path)?;
        attest(&file, false)?;
        Ok(file)
    }
    pub fn lock_file(path: &Path) -> io::Result<File> {
        let file = OpenOptions::new()
            .read(true)
            .write(true)
            .share_mode(0)
            .custom_flags(FLAGS)
            .open(path)?;
        attest(&file, false)?;
        Ok(file)
    }
    pub fn read_file(path: &Path) -> io::Result<File> {
        let file = OpenOptions::new()
            .read(true)
            .share_mode(1)
            .custom_flags(FLAGS)
            .open(path)?;
        attest(&file, false)?;
        Ok(file)
    }
    pub fn erase_open(path: &Path, directory: bool, writable: bool) -> io::Result<File> {
        let file = OpenOptions::new()
            .access_mode(if directory {
                0x30081
            } else {
                0x80030000 | if writable { 0x40000000 } else { 0 }
            })
            .share_mode(if directory { 1 } else { 0 })
            .custom_flags(FLAGS)
            .open(path)?;
        attest(&file, directory)?;
        verify_private(&file, false, directory)?;
        Ok(file)
    }
    #[link(name = "kernel32")]
    extern "system" {
        fn SetFileInformationByHandle(
            file: *mut c_void,
            class: u32,
            data: *const c_void,
            size: u32,
        ) -> i32;
    }
    pub fn tombstone(file: &File) -> io::Result<()> {
        // FileEndOfFileInfo changes the empty commit to EOF 1 in one syscall.
        // Byte contents are deliberately ignored: extension contents are undefined.
        let length: i64 = 1;
        if unsafe {
            SetFileInformationByHandle(file.as_raw_handle(), 6, (&length as *const i64).cast(), 8)
        } == 0
        {
            return Err(io::Error::last_os_error());
        }
        Ok(())
    }
    pub fn dispose(file: &File) -> io::Result<()> {
        let delete: u8 = 1;
        if unsafe {
            SetFileInformationByHandle(file.as_raw_handle(), 4, (&delete as *const u8).cast(), 1)
        } == 0
        {
            return Err(io::Error::last_os_error());
        }
        Ok(())
    }
    // ACL-only bounded traversal at reopen, including unpublished transactions.
    // Do not follow links or read content. Reparse/multi-link objects are not
    // eligible payloads at all: their existing mandatory IO attest rejects them.
    pub fn audit_private_descendants(root: &Path) -> io::Result<()> {
        fn visit(path: &Path, depth: usize, count: &mut usize) -> io::Result<()> {
            if depth > 3 || *count >= MAX_AUDIT_NODES {
                return Err(invalid("ACL audit bound"));
            }
            *count += 1;
            let file = OpenOptions::new()
                .access_mode(0x20080)
                .share_mode(7)
                .custom_flags(FLAGS)
                .open(path)?;
            let meta = file.metadata()?;
            let mut info = FileInfo::default();
            if unsafe { GetFileInformationByHandle(file.as_raw_handle(), &mut info) } == 0 {
                return Err(io::Error::last_os_error());
            }
            if meta.file_attributes() & REPARSE != 0 || (!meta.is_dir() && info.links != 1) {
                return Ok(());
            }
            if meta.is_dir() {
                let pin = directory(path, false)?;
                verify_private(&pin, false, true)?;
                for child in fs::read_dir(path)? {
                    visit(&child?.path(), depth + 1, count)?;
                }
            } else {
                verify_private(&file, false, false)?;
            }
            Ok(())
        }
        let mut count = 0;
        for child in fs::read_dir(root)? {
            visit(&child?.path(), 1, &mut count)?;
        }
        Ok(())
    }
    pub fn random_id() -> io::Result<String> {
        let mut bytes = [0u8; 16];
        if unsafe { BCryptGenRandom(std::ptr::null_mut(), bytes.as_mut_ptr(), 16, 2) } < 0 {
            return Err(invalid("OS random unavailable"));
        }
        Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
    }
}
#[cfg(not(windows))]
mod native {
    use super::*;
    fn unsupported<T>() -> io::Result<T> {
        Err(io::Error::new(
            io::ErrorKind::Unsupported,
            "Windows confinement required",
        ))
    }
    pub fn create_private_root(_: &File, _: &std::ffi::OsStr, _: bool) -> io::Result<File> {
        unsupported()
    }
    pub fn verify_private(_: &File, _: bool, _: bool) -> io::Result<()> {
        unsupported()
    }
    pub fn audit_private_descendants(_: &Path) -> io::Result<()> {
        unsupported()
    }
    pub fn create_directory(_: &File, _: &std::ffi::OsStr, _: bool) -> io::Result<File> {
        unsupported()
    }
    pub fn directory(_: &Path, _: bool) -> io::Result<File> {
        unsupported()
    }
    pub fn create_file(_: &Path) -> io::Result<File> {
        unsupported()
    }
    pub fn lock_file(_: &Path) -> io::Result<File> {
        unsupported()
    }
    pub fn read_file(_: &Path) -> io::Result<File> {
        unsupported()
    }
    pub fn erase_open(_: &Path, _: bool, _: bool) -> io::Result<File> {
        unsupported()
    }
    pub fn tombstone(_: &File) -> io::Result<()> {
        unsupported()
    }
    pub fn dispose(_: &File) -> io::Result<()> {
        unsupported()
    }
    pub fn random_id() -> io::Result<String> {
        unsupported()
    }
}
