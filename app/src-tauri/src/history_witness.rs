//! Diagnostic-only history root receipt.
use crate::history_store::Store;
use std::{io, path::Path};
pub(crate) fn publish(store: &Store, trace: Option<&Path>) -> io::Result<()> {
    let Some(trace) = trace else {
        return Ok(());
    };
    #[cfg(not(windows))]
    {
        let _ = store;
        return Err(io::Error::new(
            io::ErrorKind::Unsupported,
            "Windows root witness required",
        ));
    }
    #[cfg(windows)]
    {
        use std::io::Write;
        let (observed, volume, index) = store
            .diagnostic_root()
            .map_err(|e| io::Error::other(format!("observe: {e}")))?;
        // Only an already consumed, source-bound owner capability may change
        // the relation. Without one the ordinary trace root invariant is exact.
        let expected = crate::test_history_handoff::attested_root(store, trace)?
            .unwrap_or_else(|| trace.join("history-data/history-v1"));
        let ordinary = observed.strip_prefix(r"\\?\").unwrap_or(&observed);
        if !std::path::Path::new(ordinary)
            .as_os_str()
            .to_string_lossy()
            .eq_ignore_ascii_case(
                &expected
                    .to_string_lossy()
                    .replace('/', "\\")
                    .trim_start_matches(r"\\?\"),
            )
        {
            return Err(io::Error::other(
                "effective root differs from reserved private root",
            ));
        }
        let bytes = serde_json::to_vec(&serde_json::json!({
            "schema":1,"app_pid":std::process::id(),"run_id":trace,
            "observed_root":observed,"volume_serial":volume,"file_index":index.to_string(),
            "utc_ms":std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_err(io::Error::other)?.as_millis(),
            "source":"retained_store_root_handle",
            "handoff":crate::test_history_handoff::witness_binding()
        }))?;
        let destination = trace.join("actor-witness");
        std::fs::create_dir(&destination)?;
        let tmp = destination.join("history-root.tmp");
        let dst = destination.join("history-root.json");
        let mut f = std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&tmp)?;
        f.write_all(&bytes)?;
        f.sync_all()?;
        drop(f);
        use std::os::windows::ffi::OsStrExt;
        #[link(name = "kernel32")]
        extern "system" {
            fn MoveFileExW(source: *const u16, target: *const u16, flags: u32) -> i32;
        }
        let a: Vec<u16> = tmp.as_os_str().encode_wide().chain(Some(0)).collect();
        let b: Vec<u16> = dst.as_os_str().encode_wide().chain(Some(0)).collect();
        // Same-directory atomic rename, no REPLACE_EXISTING: stale witnesses fail.
        if unsafe { MoveFileExW(a.as_ptr(), b.as_ptr(), 0) } == 0 {
            return Err(io::Error::last_os_error());
        }
        if std::fs::read(&dst)? != bytes {
            return Err(io::Error::other("root witness readback mismatch"));
        }
        Ok(())
    }
}
