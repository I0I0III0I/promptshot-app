use std::{
    fs,
    io::{self, Write},
    path::{Path, PathBuf},
    sync::{atomic::{AtomicBool, Ordering}, Mutex, OnceLock},
};
static DIRECTORY: OnceLock<PathBuf> = OnceLock::new();
static PUBLICATION: Mutex<u64> = Mutex::new(0);
static FAILED: AtomicBool = AtomicBool::new(false);

/// Sticky process-local diagnostic health; never resets a failed session to PASS.
#[allow(dead_code)]
pub(crate) fn failed() -> bool {
    FAILED.load(Ordering::Acquire)
}

/// Void callback boundary: diagnostic IO/serialization errors must not unwind COM.
/// Disabled calls return before serialization, locking or filesystem access.
pub(crate) fn callback(name: &str, bytes: impl FnOnce() -> io::Result<Vec<u8>>) {
    if crate::qa::var_os("PROMPTSHOT_TEST_OUT").is_none() || failed() {
        return;
    }
    if let Err(error) = bytes().and_then(|bytes| publish(name, &bytes)) {
        record_failure(name, &error);
    }
}

/// One bounded best-effort failure receipt, never a recursive publication/retry.
/// Raw stderr uses fallible Write rather than eprintln!, which can itself panic.
pub(crate) fn record_failure(name: &str, error: &io::Error) {
    if crate::qa::var_os("PROMPTSHOT_TEST_OUT").is_none()
        || FAILED.swap(true, Ordering::AcqRel)
    {
        return;
    }
    let message = format!("DIAGNOSTIC_SESSION_FAILED leaf={name:.128} error={error:.1024}\n");
    let bytes = &message.as_bytes()[..message.len().min(2048)];
    let _ = io::stderr().write_all(bytes);
    let receipt = (|| -> io::Result<()> {
        let child = validated_child()?;
        let path = child.join("session.failed");
        let mut file = fs::OpenOptions::new().write(true).create_new(true).open(&path)?;
        file.write_all(bytes)?;
        file.sync_all()?;
        drop(file);
        if fs::read(path)? != bytes {
            return Err(io::Error::other("failure receipt readback mismatch"));
        }
        Ok(())
    })();
    if let Err(error) = receipt {
        let _ = writeln!(io::stderr(), "DIAGNOSTIC_FAILURE_RECEIPT_MISSING: {error}");
    }
}

// Called only after the existing PROMPTSHOT_TEST_OUT path guard validates trace.
pub(crate) fn reserve(trace: &Path) -> io::Result<()> {
    let child = trace.join("diagnostic");
    fs::create_dir(&child)?; // stale directory/witness is never reused
    let mut f = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(child.join("session.witness"))?;
    write!(f, "{}\n{}\n", std::process::id(), trace.display())?;
    f.sync_all()?;
    // Configuration-only unit probes may prepare multiple independent contexts
    // without enabling runtime hooks. Bind only an explicitly enabled process.
    if crate::qa::var_os("PROMPTSHOT_TEST_OUT").is_none() {
        return Ok(());
    }
    DIRECTORY
        .set(child)
        .map_err(|_| io::Error::other("diagnostic already reserved"))
}

// No IO or mutex: phase hooks may enqueue only after the validated reservation.
// Actual publication revalidates the witness/path on its independent writer.
pub(crate) fn phase_enabled() -> bool {
    DIRECTORY.get().is_some() && crate::qa::var_os("PROMPTSHOT_TEST_OUT").is_some()
}

fn validated_child() -> io::Result<&'static PathBuf> {
    let trace = crate::qa::var_os("PROMPTSHOT_TEST_OUT")
        .ok_or_else(|| io::Error::other("diagnostic guard absent"))?;
    let child = DIRECTORY
        .get()
        .ok_or_else(|| io::Error::other("diagnostic reservation absent"))?;
    let parent = child.parent().ok_or_else(|| io::Error::other("diagnostic parent absent"))?;
    if Path::new(&trace).canonicalize()? != parent.canonicalize()? {
        return Err(io::Error::other("diagnostic reservation stale/mismatched"));
    }
    // The startup guard owns this real directory; refuse a substituted link.
    let metadata = fs::symlink_metadata(child)?;
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if metadata.file_attributes() & 0x400 != 0 {
            return Err(io::Error::other("diagnostic reparse point refused"));
        }
    }
    if !metadata.is_dir() || metadata.file_type().is_symlink() {
        return Err(io::Error::other("diagnostic real directory required"));
    }
    let expected = format!("{}\n{}\n", std::process::id(), parent.display());
    if fs::read(child.join("session.witness"))? != expected.as_bytes() {
        return Err(io::Error::other("diagnostic session witness stale"));
    }
    Ok(child)
}

pub(crate) fn publish(name: &str, bytes: &[u8]) -> io::Result<()> {
    // Ordinary non-test calls have no filesystem mutation or fallback.
    if crate::qa::var_os("PROMPTSHOT_TEST_OUT").is_none() {
        return Ok(());
    }
    let child = validated_child()?;
    if name.is_empty() || name.contains(['/', '\\', ':']) || name.starts_with('.') {
        return Err(io::Error::other("diagnostic leaf refused"));
    }
    let mut sequence = PUBLICATION
        .lock()
        .map_err(|_| io::Error::other("diagnostic poisoned"))?;
    let tmp = child.join(format!("{name}.tmp"));
    let dst = child.join(name);
    let mut file = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&tmp)?;
    file.write_all(bytes)?;
    file.sync_all()?;
    drop(file);
    fs::rename(&tmp, &dst)?;
    if fs::read(&dst)? != bytes {
        return Err(io::Error::other("diagnostic readback mismatch"));
    }
    *sequence += 1;
    Ok(())
}
