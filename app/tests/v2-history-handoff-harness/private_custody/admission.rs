//! Private diagnostic handoff. The inherited pipe, not JSON/path/env SHA, is authority.
//! Ordinary startup has no pipe and never probes a handoff file.
// Private visibility-only wrappers. Original admission/pipe algorithms unchanged.
pub fn fixture_sources() -> std::io::Result<std::collections::BTreeMap<String,String>> { current_sources() }
pub fn fixture_read_pipe(h: std::ffi::OsString) -> std::io::Result<Vec<u8>> { read_owner_pipe(h) }
use crate::history_store::Store;
use serde::{Deserialize, Serialize};
use std::{
    collections::BTreeMap,
    ffi::OsString,
    fs, io,
    path::{Path, PathBuf},
    sync::OnceLock,
};

fn denied(s: &str) -> io::Error {
    io::Error::other(s.to_owned())
}
fn digest(bytes: &[u8]) -> String {
    // Windows system SHA256: no new product dependency or hash implementation.
    native_sha256(bytes).expect("diagnostic SHA256 failed closed")
}
#[cfg(windows)]
fn native_sha256(bytes: &[u8]) -> io::Result<String> {
    type H = *mut std::ffi::c_void;
    #[link(name = "bcrypt")]
    extern "system" {
        fn BCryptOpenAlgorithmProvider(
            h: *mut H,
            name: *const u16,
            implementation: *const u16,
            flags: u32,
        ) -> i32;
        fn BCryptHash(
            h: H,
            secret: *const u8,
            secret_len: u32,
            input: *const u8,
            input_len: u32,
            output: *mut u8,
            output_len: u32,
        ) -> i32;
        fn BCryptCloseAlgorithmProvider(h: H, flags: u32) -> i32;
    }
    struct Algorithm(H);
    impl Drop for Algorithm {
        fn drop(&mut self) {
            unsafe {
                BCryptCloseAlgorithmProvider(self.0, 0);
            }
        }
    }
    let count = u32::try_from(bytes.len()).map_err(|_| denied("SHA input bound"))?;
    let name: Vec<u16> = "SHA256".encode_utf16().chain(Some(0)).collect();
    let mut h = std::ptr::null_mut();
    if unsafe { BCryptOpenAlgorithmProvider(&mut h, name.as_ptr(), std::ptr::null(), 0) } < 0 {
        return Err(denied("SHA provider"));
    }
    let h = Algorithm(h);
    let mut output = [0u8; 32];
    if unsafe {
        BCryptHash(
            h.0,
            std::ptr::null(),
            0,
            bytes.as_ptr(),
            count,
            output.as_mut_ptr(),
            32,
        )
    } < 0
    {
        return Err(denied("SHA hash"));
    }
    Ok(output.iter().map(|b| format!("{b:02x}")).collect())
}
#[cfg(not(windows))]
fn native_sha256(_: &[u8]) -> io::Result<String> {
    Err(denied("Windows SHA required"))
}

fn repo() -> PathBuf {
    let manifest = Path::new(env!("CARGO_MANIFEST_DIR"));
    if manifest.file_name().is_some_and(|s| s == "src-tauri") {
        manifest.ancestors().nth(2).unwrap().to_owned()
    } else {
        manifest.ancestors().nth(3).unwrap().to_owned()
    }
}
fn utc_ms() -> io::Result<i64> {
    i64::try_from(
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map_err(io::Error::other)?
            .as_millis(),
    )
    .map_err(io::Error::other)
}
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
struct RootIdentity {
    path: String,
    volume: u32,
    index: u64,
    store_id: String,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct RuntimeReceipt {
    version: u32,
    run: String,
    generation: String,
    trace: String,
    udf: String,
    nonce: String,
    issued_ms: i64,
    source: BTreeMap<String, String>,
    candidate_sha256: String,
    root: RootIdentity,
    manifest_sha256: String,
    predecessor: String,
}
/// Only transported by an owned, explicitly inherited pipe. Never read from a file.
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct OwnerEnvelope {
    pub(crate) recipient_pid: u32,
    pub(crate) receipt: Vec<u8>,
    pub(crate) sealed_sha256: String,
    pub(crate) predecessor: Vec<u8>,
}
struct Attestation {
    trace: PathBuf,
    root: PathBuf,
    identity: RootIdentity,
    source: BTreeMap<String, String>,
    receipt_sha: String,
    generation: String,
    guard_sha: String,
    _pins: Vec<fs::File>,
}
static ADMITTED: OnceLock<Attestation> = OnceLock::new();
fn ordinary(path: &Path) -> PathBuf {
    let s = path.to_string_lossy();
    PathBuf::from(s.strip_prefix(r"\\?\").unwrap_or(&s))
}
fn same(a: &Path, b: &Path) -> bool {
    ordinary(a)
        .to_string_lossy()
        .replace('/', "\\")
        .eq_ignore_ascii_case(&ordinary(b).to_string_lossy().replace('/', "\\"))
}
fn checked(path: &Path, anchor: &Path) -> io::Result<()> {
    let s = path.to_str().ok_or_else(|| denied("nonunicode"))?;
    let b = s.as_bytes();
    if b.len() < 3
        || !b[0].is_ascii_alphabetic()
        || b[1] != b':'
        || !matches!(b[2], b'/' | b'\\')
        || s.split(['/', '\\']).skip(1).any(|p| {
            p.is_empty()
                || p == "."
                || p == ".."
                || !p.is_ascii()
                || p.ends_with(['.', ' '])
                || p.contains([':', '*', '?', '\0'])
        })
    {
        return Err(denied("ambiguous drive path"));
    }
    let rel = path
        .strip_prefix(anchor)
        .map_err(|_| denied("outside owned anchor"))?;
    if rel.as_os_str().is_empty() {
        return Err(denied("private descendant required"));
    }
    let source = repo();
    let rel = path
        .strip_prefix(&source)
        .map_err(|_| denied("outside source"))?;
    let mut current = source;
    for c in std::iter::once(None).chain(rel.components().map(Some)) {
        if let Some(std::path::Component::Normal(n)) = c {
            current.push(n);
        } else if c.is_some() {
            return Err(denied("component"));
        }
        let m = fs::symlink_metadata(&current)?;
        #[cfg(windows)]
        {
            use std::os::windows::fs::MetadataExt;
            if m.file_attributes() & 0x400 != 0 {
                return Err(denied("reparse"));
            }
        }
        if !m.is_dir() || m.file_type().is_symlink() {
            return Err(denied("real directory required"));
        }
    }
    Ok(())
}
fn current_sources() -> io::Result<BTreeMap<String, String>> {
    let mut names = [
        "lib.rs",
        "project.rs",
        "project_background.rs",
        "history_store.rs",
        "history_policy.rs",
        "history_purge.rs",
        "history_adapter.rs",
        "history_runtime.rs",
        "history_witness.rs",
        "test_webview_profile.rs",
        "test_diagnostic.rs",
        "test_history_handoff.rs",
    ]
    .map(|s| format!("app/src-tauri/src/{s}"))
    .to_vec();
    names.extend(
        [
            "lib.rs",
            "owner_process.rs",
            "Cargo.toml",
            "Cargo.lock",
            "prepare.ts",
            "controller.py",
            "controller_tests.py",
            "run.py",
        ]
        .map(|s| format!("app/tests/v2-history-handoff-harness/{s}")),
    );
    names.extend(
        [
            "offline.rs",
            "core_tests.rs",
            "controller.py",
            "run.py",
            "integration_red.py",
        ]
        .map(|s| format!("app/tests/v2-history-handoff-integration-harness/{s}")),
    );
    names
        .into_iter()
        .map(|s| Ok((s.clone(), digest(&fs::read(repo().join(&s))?))))
        .collect()
}
fn exit_proof(v: &serde_json::Value) -> io::Result<()> {
    if v["original_handle_wait"] != true
        || v["job_assigned_before_resume"] != true
        || v["job_active"] != 0
        || v["exit_code"] != 0
        || v["pid"].as_u64().filter(|p| *p > 0).is_none()
        || v["creation_filetime"].as_u64().filter(|t| *t > 0).is_none()
        || v["image_sha256"]
            .as_str()
            .filter(|s| s.len() == 64 && s.bytes().all(|b| b.is_ascii_hexdigit()))
            .is_none()
    {
        return Err(denied("missing original owner exit/empty Job attestation"));
    }
    Ok(())
}
fn validate_envelope(
    trace: &Path,
    udf: &Path,
    e: OwnerEnvelope,
    candidate: &str,
    now: i64,
) -> io::Result<Attestation> {
    if e.recipient_pid != std::process::id()
        || e.receipt.len() > 32768
        || digest(&e.receipt) != e.sealed_sha256
    {
        return Err(denied("unsealed/foreign recipient"));
    }
    let r: RuntimeReceipt = serde_json::from_slice(&e.receipt)?;
    if !matches!(r.generation.as_str(), "A" | "B")
        || r.version != 1
        || r.nonce.is_empty()
        || r.issued_ms > now
        || now
            .checked_sub(r.issued_ms)
            .filter(|v| *v <= 120_000)
            .is_none()
        || r.candidate_sha256 != candidate
        || r.source != current_sources()?
    {
        return Err(denied("session/source/candidate/time binding"));
    }
    let run = PathBuf::from(&r.run);
    checked(&run, &repo().join("app/tests/out"))?;
    let expected_trace = run.join(&r.generation);
    let root = run.join("shared-history/history-v1");
    if !same(trace, &expected_trace)
        || !same(udf, &expected_trace.join("webview-data"))
        || !same(Path::new(&r.trace), &expected_trace)
        || !same(Path::new(&r.udf), udf)
        || !same(Path::new(&r.root.path), &root)
    {
        return Err(denied("guard/profile/derived root binding"));
    }
    checked(&expected_trace, &run)?;
    checked(&expected_trace.join("webview-data"), &run)?;
    checked(&root, &run.join("shared-history"))?;
    let manifest = fs::read(run.join("seed-manifest/receipt.json"))?;
    if digest(&manifest) != r.manifest_sha256
        || digest(&e.predecessor) != r.predecessor
        || fs::read(expected_trace.join("handoff/receipt.json"))? != e.receipt
    {
        return Err(denied("manifest/predecessor/publication drift"));
    }
    let seed: serde_json::Value = serde_json::from_slice(&manifest)?;
    let seed_root: RootIdentity = serde_json::from_value(seed["root"].clone())?;
    let seed_sources: BTreeMap<String, String> = serde_json::from_value(seed["source"].clone())?;
    if seed_root != r.root || seed_sources != r.source || seed["closed_parent_readback"] != true {
        return Err(denied("seed identity/source/readback"));
    }
    exit_proof(&seed["seeder_exit"])?;
    if seed["seeder_exit"]["generation"] != "S" {
        return Err(denied("seeder generation"));
    }
    if r.generation == "A" {
        if e.predecessor != manifest {
            return Err(denied("A seeder predecessor"));
        }
    } else {
        if fs::read(run.join("A/exit/receipt.json"))? != e.predecessor {
            return Err(denied("A original completion drift"));
        }
        let proof: serde_json::Value = serde_json::from_slice(&e.predecessor)?;
        exit_proof(&proof)?;
        if proof["generation"] != "A" {
            return Err(denied("predecessor generation"));
        }
    }
    Ok(Attestation {
        trace: expected_trace,
        root,
        identity: r.root,
        source: r.source,
        receipt_sha: e.sealed_sha256,
        generation: r.generation,
        guard_sha: String::new(),
        _pins: vec![],
    })
}
/// `None` is the ordinary path. A present invalid handle always refuses; no fallback.
/// Called only AFTER the unchanged guard reserves a fresh trace/profile.
pub(crate) fn prepare(
    trace: Option<&Path>,
    udf: Option<&Path>,
    channel: Option<OsString>,
) -> io::Result<Option<PathBuf>> {
    let Some(channel) = channel else {
        return Ok(None);
    };
    let trace = trace.ok_or_else(|| denied("handoff requires private test guard"))?;
    let udf = udf.ok_or_else(|| denied("handoff requires validated profile custody"))?;
    let expected_session = format!("{}\n{}\n", std::process::id(), trace.display());
    let session = fs::read(trace.join("diagnostic/session.witness"))?;
    if session != expected_session.as_bytes() {
        return Err(denied("current private guard session required"));
    }
    let payload = read_owner_pipe(channel)?;
    // PROJECT-LOCAL only: bind suspended original PID/FILETIME and live parent
    // before the unchanged source/candidate/root/predecessor admission below.
    let payload = crate::unwrap_bound_payload(payload)?;
    let envelope: OwnerEnvelope = serde_json::from_slice(&payload)?;
    let candidate = digest(&fs::read(std::env::current_exe()?)?);
    let mut a = validate_envelope(trace, udf, envelope, &candidate, utc_ms()?)?;
    // Never let Runtime's ordinary NotFound/create path recreate a missing leaf.
    // Keep the existing real directories pinned across preflight -> actor open.
    a.guard_sha = digest(&session);
    a._pins = pin_existing(&a.root)?;
    a._pins.extend(pin_existing(&a.trace.join("diagnostic"))?);
    let store = Store::open(&a.root)?;
    validate_store(&store, &a)?;
    drop(store);
    if ADMITTED.get().is_some() {
        return Err(denied("handoff already admitted"));
    }
    // Atomic durable one-use burn, before any Store open or startup purge.
    use std::io::Write;
    let mut f = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(a.trace.join("consumed"))?;
    f.write_all(a.receipt_sha.as_bytes())?;
    f.sync_all()?;
    let root = a.root.clone();
    ADMITTED
        .set(a)
        .map_err(|_| denied("handoff raced/replayed"))?;
    Ok(Some(root))
}
/// Called from the existing actor witness BEFORE ready or startup purge.
/// Store ownership/sharing/ACL checks remain authoritative and unchanged.
pub(crate) fn attested_root(store: &Store, trace: &Path) -> io::Result<Option<PathBuf>> {
    let Some(a) = ADMITTED.get() else {
        return Ok(None);
    };
    if !same(trace, &a.trace) || a.source != current_sources()? {
        return Err(denied("actor trace/source drift"));
    }
    if digest(&fs::read(trace.join("diagnostic/session.witness"))?) != a.guard_sha {
        return Err(denied("actor private guard session drift"));
    }
    validate_store(store, a)?;
    Ok(Some(a.root.clone()))
}
fn validate_store(store: &Store, a: &Attestation) -> io::Result<()> {
    let (path, volume, index) = store.diagnostic_root()?;
    let entries = store.list(1)?;
    let id = &entries
        .first()
        .ok_or_else(|| denied("attested seed missing"))?
        .store_id;
    if !same(Path::new(&path), &a.root)
        || volume != a.identity.volume
        || index != a.identity.index
        || *id != a.identity.store_id
    {
        return Err(denied("actor physical Store substitution"));
    }
    Ok(())
}
pub(crate) fn witness_binding() -> Option<serde_json::Value> {
    ADMITTED.get().map(|a|serde_json::json!({"generation":a.generation,"sealed_sha256":a.receipt_sha,"store_id":a.identity.store_id,"source":a.source,"mode":"diagnostic_inherited_owner_pipe"}))
}
#[cfg(windows)]
fn pin_existing(root: &Path) -> io::Result<Vec<fs::File>> {
    use std::os::windows::fs::OpenOptionsExt;
    root.ancestors()
        .take_while(|p| p.starts_with(repo()))
        .map(|p| {
            let f = fs::OpenOptions::new()
                .access_mode(0x20081)
                .share_mode(1)
                .custom_flags(0x02200000)
                .open(p)?;
            use std::os::windows::fs::MetadataExt;
            let m = f.metadata()?;
            if !m.is_dir() || m.file_attributes() & 0x400 != 0 {
                return Err(denied("pin reparse/non-directory"));
            }
            Ok(f)
        })
        .collect()
}
#[cfg(not(windows))]
fn pin_existing(_: &Path) -> io::Result<Vec<fs::File>> {
    Err(denied("Windows pins required"))
}

#[cfg(windows)]
fn read_owner_pipe(channel: OsString) -> io::Result<Vec<u8>> {
    use std::os::windows::io::{FromRawHandle, OwnedHandle, RawHandle};
    type Handle = *mut std::ffi::c_void;
    #[link(name = "kernel32")]
    extern "system" {
        fn GetHandleInformation(h: Handle, flags: *mut u32) -> i32;
        fn GetFileType(h: Handle) -> u32;
        fn PeekNamedPipe(
            h: Handle,
            b: *mut u8,
            n: u32,
            read: *mut u32,
            available: *mut u32,
            left: *mut u32,
        ) -> i32;
        fn ReadFile(
            h: Handle,
            b: *mut u8,
            n: u32,
            read: *mut u32,
            overlapped: *mut std::ffi::c_void,
        ) -> i32;
    }
    let text = channel
        .to_str()
        .ok_or_else(|| denied("pipe handle unicode"))?;
    if text.is_empty() || !text.bytes().all(|c| c.is_ascii_digit()) {
        return Err(denied("numeric inherited pipe handle required"));
    }
    let raw: usize = text.parse().map_err(|_| denied("pipe handle format"))?;
    if raw == 0 || raw == usize::MAX {
        return Err(denied("invalid pipe handle"));
    }
    let h = raw as Handle;
    let mut flags = 0;
    if unsafe { GetHandleInformation(h, &mut flags) } == 0
        || flags & 1 == 0
        || unsafe { GetFileType(h) } != 3
    {
        return Err(denied("explicit inherited pipe required"));
    }
    let _owned = unsafe { OwnedHandle::from_raw_handle(h as RawHandle) };
    let started = std::time::Instant::now();
    let mut bytes = Vec::new();
    loop {
        let mut available = 0;
        let ok = unsafe {
            PeekNamedPipe(
                h,
                std::ptr::null_mut(),
                0,
                std::ptr::null_mut(),
                &mut available,
                std::ptr::null_mut(),
            )
        };
        if ok == 0 {
            let e = io::Error::last_os_error();
            if e.raw_os_error() == Some(109) && !bytes.is_empty() {
                return Ok(bytes);
            }
            return Err(e);
        }
        if available > 0 {
            if bytes.len() + available as usize > 65536 {
                return Err(denied("pipe envelope bound"));
            }
            let mut b = vec![0u8; available as usize];
            let mut got = 0;
            if unsafe { ReadFile(h, b.as_mut_ptr(), available, &mut got, std::ptr::null_mut()) }
                == 0
            {
                return Err(io::Error::last_os_error());
            }
            b.truncate(got as usize);
            bytes.extend(b);
        }
        if started.elapsed() > std::time::Duration::from_secs(2) {
            return Err(denied("owner pipe deadline/EOF missing"));
        }
        std::thread::sleep(std::time::Duration::from_millis(2));
    }
}
#[cfg(not(windows))]
fn read_owner_pipe(_: OsString) -> io::Result<Vec<u8>> {
    Err(denied("Windows inherited pipe required"))
}

#[cfg(test)]
mod runtime_contracts {
    use super::*;
    #[test]
    fn no_channel_no_guard_no_io() {
        assert_eq!(prepare(None, None, None).unwrap(), None);
        assert_eq!(
            prepare(
                Some(Path::new("C:/never-open-this-ordinary-path")),
                None,
                None
            )
            .unwrap(),
            None
        );
    }
    #[test]
    fn handoff_without_guard_refuses() {
        assert!(prepare(None, None, Some("1".into())).is_err());
    }
    #[test]
    fn malformed_or_missing_channel_refuses_without_fallback() {
        for s in ["", "C:/foreign.json", "-1", "0", "18446744073709551615"] {
            assert!(read_owner_pipe(s.into()).is_err());
            assert!(prepare(
                Some(Path::new("C:/unopened")),
                Some(Path::new("C:/unopened/webview-data")),
                Some(s.into())
            )
            .is_err());
        }
    }
}
