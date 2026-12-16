"""Offline SYNTH: exact capture hook extraction, real publisher, no COM/app launch."""
from pathlib import Path
import os, subprocess, sys, json, hashlib
ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT/'tests/out/v2-diagnostic-noabort-fix'
APP = ROOT/'app'
OUT.mkdir(parents=True, exist_ok=True)
mode = sys.argv[1] if len(sys.argv)>1 else 'green'
baseline = OUT/'before' if mode == 'red-generic' else ROOT
source = (baseline/'app/src-tauri/src/capture.rs').read_text(encoding='utf-8')
hooks = source[source.index('pub fn test_hook_pub('):source.index('#[cfg(test)]', source.index('pub fn test_hook_pub('))]
diag = (baseline/'app/src-tauri/src/test_diagnostic.rs').read_text(encoding='utf-8')
# Inject only the readback syscall seam, leaving guard/write/sync/rename exact.
diag = diag.replace('fs::read(&dst)?', 'crate::readback(&dst)?').replace('io::stderr()', 'crate::diagnostic_stderr()')
crate = OUT/('probe-'+mode)
(crate/'src').mkdir(parents=True, exist_ok=True)
(crate/'Cargo.toml').write_text('[package]\nname="diagnostic-noabort-probe"\nversion="0.0.0"\nedition="2021"\n[dependencies]\nserde_json="1"\n[workspace]\n', encoding='utf-8')
prefix = '''#![allow(dead_code)]
use std::{fs, io, path::{Path, PathBuf}, sync::atomic::{AtomicU8, Ordering}};
struct AppHandle;
static READBACK: AtomicU8 = AtomicU8::new(0);
static STDERR_FAULT: AtomicU8 = AtomicU8::new(0);
struct DiagnosticStderr;
fn diagnostic_stderr() -> DiagnosticStderr { DiagnosticStderr }
impl io::Write for DiagnosticStderr {
 fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
  if STDERR_FAULT.load(Ordering::SeqCst) != 0 { Err(io::Error::other("SYNTH stderr refused")) }
  else { io::Write::write(&mut io::stderr(),bytes) }
 }
 fn flush(&mut self) -> io::Result<()> { Ok(()) }
}
fn readback(path: &Path) -> io::Result<Vec<u8>> {
    match READBACK.load(Ordering::SeqCst) {
        1 => Ok(b"wrong".to_vec()),
        2 => Err(io::Error::from_raw_os_error(32)),
        _ => fs::read(path),
    }
}
'''
base = r'''
#[cfg(test)] mod tests {
use super::*;
use std::os::windows::fs::OpenOptionsExt;
fn setup(name: &str) -> PathBuf {
 let p = PathBuf::from(std::env::var_os("SYNTH_ROOT").unwrap()).join(name);
 fs::create_dir(&p).unwrap();
 std::env::set_var("PROMPTSHOT_TEST_OUT", &p);
 crate::test_diagnostic::reserve(&p).unwrap(); p
}
#[test] fn callback_io32_must_not_unwind() {
 let p = setup("io32");
 let held = fs::OpenOptions::new().write(true).share_mode(0).open(p.join("diagnostic/session.witness")).unwrap();
 assert_eq!(crate::test_diagnostic::publish("quick.json", b"SYNTH").unwrap_err().raw_os_error(), Some(32));
 let outcome = std::panic::catch_unwind(|| test_hook_pub("quick.json", &serde_json::json!({"synth":true})));
 assert!(outcome.is_ok(), "IO32 escaped the actual void callback hook");
 drop(held);
}
}
'''
extra = r'''
#[cfg(test)] mod safety {
use super::*;
use std::os::windows::fs::OpenOptionsExt;
fn setup(name: &str) -> PathBuf {
 let p = PathBuf::from(std::env::var_os("SYNTH_ROOT").unwrap()).join(name);
 fs::create_dir(&p).unwrap(); std::env::set_var("PROMPTSHOT_TEST_OUT", &p);
 crate::test_diagnostic::reserve(&p).unwrap(); p
}
fn both(name: &str) {
 test_hook_pub(name, &serde_json::json!({"synth":true}));
 test_hook(&AppHandle, name, &vec![1u8,2,3]);
}
fn failed(p: &Path) {
 assert!(crate::test_diagnostic::failed());
 let b = fs::read(p.join("diagnostic/session.failed")).unwrap();
 assert!(b.len()<=2048); assert!(String::from_utf8_lossy(&b).contains("DIAGNOSTIC_SESSION_FAILED"));
}
#[test] fn repeated_callbacks_sticky_failed_witness() {
 let p=setup("repeated"); fs::write(p.join("diagnostic/quick.json"), b"old").unwrap();
 let held=fs::OpenOptions::new().read(true).share_mode(1).open(p.join("diagnostic/quick.json")).unwrap();
 for _ in 0..32 { both("quick.json"); }
 failed(&p); let first=fs::read(p.join("diagnostic/session.failed")).unwrap();
 drop(held); both("success.json"); failed(&p);
 assert_eq!(first,fs::read(p.join("diagnostic/session.failed")).unwrap());
}
#[test] fn witness_read_handle_io32_no_panic() {
 let p=setup("readhandle");
 let held=fs::OpenOptions::new().write(true).share_mode(0).open(p.join("diagnostic/session.witness")).unwrap();
 let e=crate::test_diagnostic::publish("quick.json",b"x").unwrap_err(); assert_eq!(e.raw_os_error(),Some(32));
 both("quick.json"); assert!(crate::test_diagnostic::failed()); drop(held);
 assert!(!p.join("diagnostic/quick.json").exists());
}
#[test] fn readback_mismatch_no_panic() {
 let p=setup("readback"); READBACK.store(1,Ordering::SeqCst); both("readback.json"); failed(&p);
}
#[test] fn readback_io32_no_panic() {
 let p=setup("readback32"); READBACK.store(2,Ordering::SeqCst); both("readback.json"); failed(&p);
}
#[test] fn invalid_reservation_no_outside_write() {
 let p=setup("invalid"); let outside=p.with_file_name("outside"); fs::create_dir(&outside).unwrap();
 std::env::set_var("PROMPTSHOT_TEST_OUT",&outside); both("quick.json");
 assert!(crate::test_diagnostic::failed()); assert_eq!(fs::read_dir(outside).unwrap().count(),0);
 assert!(!p.join("diagnostic/session.failed").exists());
}
#[test] fn absent_reservation_no_write() {
 let p=PathBuf::from(std::env::var_os("SYNTH_ROOT").unwrap()).join("absent"); fs::create_dir(&p).unwrap();
 std::env::set_var("PROMPTSHOT_TEST_OUT",&p); both("quick.json");
 assert!(crate::test_diagnostic::failed()); assert_eq!(fs::read_dir(p).unwrap().count(),0);
}
#[test] fn failure_writer_refusal_retains_atomic_flag() {
 let p=setup("writer-refusal"); fs::create_dir(p.join("diagnostic/session.failed")).unwrap();
 READBACK.store(2,Ordering::SeqCst); for _ in 0..32 { both("quick.json"); }
 assert!(crate::test_diagnostic::failed()); assert!(p.join("diagnostic/session.failed").is_dir());
}
#[test] fn disabled_no_serialization_no_io_even_after_failure() {
 std::env::remove_var("PROMPTSHOT_TEST_OUT");
 crate::test_diagnostic::callback("off.json", || panic!("disabled serializer ran"));
 both("off.json"); assert!(!crate::test_diagnostic::failed());
}
#[test] fn serialization_failure_is_failed_not_unwind() {
 let p=setup("serialize");
 crate::test_diagnostic::callback("quick.json", || Err(io::Error::other("SYNTH serialize refused")));
 failed(&p); assert!(!p.join("diagnostic/quick.json").exists());
}
#[test] fn generic_callback_io32_must_not_unwind() {
 let p=setup("generic");
 let held=fs::OpenOptions::new().write(true).share_mode(0).open(p.join("diagnostic/session.witness")).unwrap();
 test_hook(&AppHandle,"quick.json", &vec![1u8,2,3]);
 assert!(crate::test_diagnostic::failed()); drop(held);
}
#[test] fn nominal_both_hooks_roundtrip() {
 let p=setup("nominal");
 test_hook_pub("json.json", &serde_json::json!({"synth":true}));
 test_hook(&AppHandle,"bytes.bin", &vec![1u8,2,3]);
 assert_eq!(serde_json::from_slice::<serde_json::Value>(&fs::read(p.join("diagnostic/json.json")).unwrap()).unwrap(),serde_json::json!({"synth":true}));
 assert_eq!(fs::read(p.join("diagnostic/bytes.bin")).unwrap(),vec![1u8,2,3]);
 assert!(!crate::test_diagnostic::failed());
}
#[test] fn stale_witness_no_write() {
 let p=setup("stale"); fs::write(p.join("diagnostic/session.witness"),b"foreign").unwrap();
 both("quick.json"); assert!(crate::test_diagnostic::failed());
 assert!(!p.join("diagnostic/quick.json").exists()); assert!(!p.join("diagnostic/session.failed").exists());
}
#[test] fn disabled_after_failure_no_extra_work() {
 let p=setup("disabled-after"); crate::test_diagnostic::callback("bad", || Err(io::Error::other("SYNTH")));
 let before=fs::read_dir(p.join("diagnostic")).unwrap().count();
 std::env::remove_var("PROMPTSHOT_TEST_OUT");
 crate::test_diagnostic::callback("off.json",|| panic!("disabled serializer ran")); both("off.json");
 assert_eq!(fs::read_dir(p.join("diagnostic")).unwrap().count(),before); assert!(crate::test_diagnostic::failed());
}
#[test] fn failure_receipt_is_bounded() {
 let p=setup("bounded");
 crate::test_diagnostic::callback("bounded", || Err(io::Error::other("SYNTH".repeat(2000)))); failed(&p);
}
#[test] fn raw_stderr_refusal_no_panic_flag_retained() {
 let p=setup("stderr-refusal"); STDERR_FAULT.store(1,Ordering::SeqCst);
 crate::test_diagnostic::callback("bad", || Err(io::Error::other("SYNTH refused")));
 failed(&p);
}
#[test] fn actual_phase_writer_io32_marks_session_failed() {
 let p=setup("phase-writer");
 let held=fs::OpenOptions::new().write(true).share_mode(0).open(p.join("diagnostic/session.witness")).unwrap();
 let trace=crate::editor_phase::Trace::new(Some(1)); trace.phase("SYNTH.phase",None);
 let deadline=std::time::Instant::now()+std::time::Duration::from_secs(2);
 while !crate::test_diagnostic::failed() && std::time::Instant::now()<deadline { std::thread::sleep(std::time::Duration::from_millis(1)); }
 assert!(crate::test_diagnostic::failed()); drop(held);
}
#[test] fn invalid_leaf_no_escape() {
 let p=setup("leaf"); both("../escape"); failed(&p); assert!(!p.join("escape").exists());
}
}
'''
if mode == 'red-generic':
 base = base.replace('test_hook_pub("quick.json", &serde_json::json!({"synth":true}))', 'test_hook(&AppHandle, "quick.json", &vec![1u8,2,3])')
phase = ('#[path = '+json.dumps(str(APP/'src-tauri/src/editor_phase.rs'))+'] mod editor_phase;\n') if mode.startswith('green') else ''
(crate/'src/lib.rs').write_text(prefix+'\nmod test_diagnostic {\n'+diag+'\n}\n'+hooks+phase+base+(extra if mode.startswith('green') else ''),encoding='utf-8')
env=os.environ.copy(); env['CARGO_TARGET_DIR']=str(OUT/'unit-target'); env.pop('PROMPTSHOT_TEST_OUT',None)
runroot=OUT/('synth-'+mode); runroot.mkdir(exist_ok=False); env['SYNTH_ROOT']=str(runroot)
cmd=['cargo','test','--offline','--manifest-path',str(crate/'Cargo.toml'),'--no-run']
p=subprocess.run(cmd,env=env,capture_output=True,text=True); (OUT/(mode+'-compile.log')).write_text(p.stdout+p.stderr,encoding='utf-8')
if p.returncode: print(p.stdout+p.stderr); sys.exit(p.returncode)
# Run each test in its own process so env/OnceLock/failed state cannot leak.
p=subprocess.run(['cargo','test','--offline','--manifest-path',str(crate/'Cargo.toml'),'--','--list'],env=env,capture_output=True,text=True,check=True)
names=[s.split(': test')[0] for s in p.stdout.splitlines() if ': test' in s]
results=[]
for name in names:
 cmd=['cargo','test','--offline','--manifest-path',str(crate/'Cargo.toml'),name,'--','--exact','--nocapture','--test-threads=1']
 p=subprocess.run(cmd,env=env,capture_output=True,text=True)
 (OUT/(mode+'-'+name.replace('::','-')+'.log')).write_text(p.stdout+p.stderr,encoding='utf-8')
 results.append({'test':name,'exit':p.returncode})
print(json.dumps(results,indent=2)); (OUT/(mode+'-results.json')).write_text(json.dumps(results,indent=2),encoding='utf-8')
sys.exit(1 if any(r['exit'] for r in results) else 0)
