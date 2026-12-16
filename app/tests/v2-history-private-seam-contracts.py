"""Offline contracts. Extract the LIVE production resolver into a SYNTH-only actor harness.
No Tauri app/window, production directories, registry, environment mutation or network.
"""
from pathlib import Path
import json
import unittest

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / 'app/src-tauri/src'
OUT = ROOT / 'app/tests/out/v2-history-private-seam'


def production_resolver():
    adapter = (SRC / 'history_adapter.rs').read_text(encoding='utf-8')
    production = adapter.split('#[cfg(not(test))]', 1)[1].split('#[cfg(test)]', 1)[0]
    return production.split('        move || {\n', 1)[1].split('\n        },\n        rt::system_clock,', 1)[0]


class PrivateSeamContracts(unittest.TestCase):
    def test_guard_reserves_before_builder_and_moves_option_into_setup(self):
        source = (SRC / 'lib.rs').read_text(encoding='utf-8').split('pub fn run()', 1)[1]
        self.assertIn('let private_history_root = test_webview_profile::reserve_history(', source)
        prepare = source.index('test_webview_profile::prepare(')
        reserve = source.index('test_webview_profile::reserve_history(')
        builder = source.index('tauri::Builder::default()')
        self.assertLess(prepare, reserve)
        self.assertLess(reserve, builder)
        reservation = source[reserve:builder]
        self.assertIn('&context', reservation)
        self.assertIn('std::env::var_os("PROMPTSHOT_TEST_OUT")', reservation)
        self.assertIn('.expect("racine historique de test invalide : lancement refusé")', reservation)
        self.assertNotIn('unwrap_or', reservation)
        self.assertIn('.setup(move |app| {', source)
        self.assertEqual(source.count('history_adapter::initialize(app.handle(), private_history_root)'), 1)

    def test_live_private_resolver_short_circuits_production_and_both_cfg_signatures(self):
        adapter = (SRC / 'history_adapter.rs').read_text(encoding='utf-8')
        body = production_resolver()
        self.assertIn('if let Some(root) = private_root {\n                return Ok(private_store_root(root));\n            }', body)
        self.assertLess(body.index('return Ok(private_store_root(root))'), body.index('.app_local_data_dir()'))
        self.assertIn('pub fn initialize(app: &AppHandle, private_root: Option<std::path::PathBuf>)', adapter)
        self.assertIn('pub fn initialize(app: &AppHandle, _private_root: Option<std::path::PathBuf>)', adapter)
        stub = adapter.split('#[cfg(test)]\npub fn initialize', 1)[1].split('\npub fn capture', 1)[0]
        self.assertIn('app.manage(HistoryState(Err(Fault::WorkerStopped)))', stub)
        self.assertNotIn('Runtime::start', stub)
        self.assertNotIn('var_os', adapter)


def generate_harness():
    # Exact production closure body, not a handwritten model of root selection.
    body = production_resolver()
    harness = OUT / 'resolver-harness'
    harness.mkdir(exist_ok=True)
    modules = '\n'.join(f'#[path = {json.dumps((SRC / (name + ".rs")).as_posix())}]\nmod {name};' for name in ['history_policy', 'history_store', 'history_runtime'])
    code = modules + '\n' + '''
#[cfg(test)]
mod private_seam_tests {
    use super::history_runtime::{Runtime, Fault, Request, Reply};
    use super::history_policy::TimestampInput;
    use std::{path::PathBuf, sync::{Arc, atomic::{AtomicUsize, Ordering}}, time::{Duration, UNIX_EPOCH}};
    // Exact live helper is injected below alongside the live resolver body.
    struct SyntheticApp { parent: PathBuf, calls: Arc<AtomicUsize>, refuse: bool }
    impl SyntheticApp {
        fn path(&self) -> &Self { self }
        fn app_local_data_dir(&self) -> Result<PathBuf, ()> {
            self.calls.fetch_add(1, Ordering::SeqCst);
            if self.refuse { Err(()) } else { Ok(self.parent.clone()) }
        }
    }
    fn live_resolver(private_root: Option<PathBuf>, app_for_root: SyntheticApp) -> impl FnOnce() -> Result<PathBuf, Fault> {
        move || {
''' + body + '''
        }
    }
    fn fixture() -> PathBuf {
        let base = PathBuf::from(env!("CARGO_MANIFEST_DIR")).parent().unwrap().join("fixtures");
        std::fs::create_dir_all(&base).unwrap();
        let trace = base.join(format!("SYNTH-{}-{}", std::process::id(), std::time::SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos()));
        std::fs::create_dir(&trace).unwrap();
        trace
    }
    #[test]
    fn private_actor_capture_writes_only_beneath_reserved_leaf() {
        // Reservation/Context helper itself is exercised by the product's window test.
        // Here reserve the same exclusive container and run the exact live IO resolver.
        let trace = fixture();
        let container = trace.join("history-data");
        std::fs::create_dir(&container).unwrap();
        let root = container.join("history-v1");
        assert!(!root.exists());
        let calls = Arc::new(AtomicUsize::new(0));
        let forbidden = trace.join("FORBIDDEN-production");
        let app = SyntheticApp { parent: forbidden.clone(), calls: calls.clone(), refuse: true };
        let runtime = Runtime::start(live_resolver(Some(root.clone()), app), || TimestampInput::UnixMillis(1234)).unwrap();
        let mut bytes = Vec::new();
        { let mut encoder = png::Encoder::new(&mut bytes, 1, 1); encoder.set_color(png::ColorType::Rgba); encoder.set_depth(png::BitDepth::Eight); encoder.write_header().unwrap().write_image_data(&[12,34,56,255]).unwrap(); }
        let bytes = Arc::new(bytes);
        runtime.capture(1, UNIX_EPOCH + Duration::from_millis(123), "area", &bytes, &bytes).unwrap();
        let Reply::Page(page) = runtime.request(Request::List { cursor: None }).unwrap().wait().unwrap() else { panic!("page"); };
        assert_eq!(page.records.len(), 1);
        let Reply::Restore(restored) = runtime.request(Request::Restore(page.records[0].entry_id.clone())).unwrap().wait().unwrap() else { panic!("restore"); };
        assert_eq!(restored.original, *bytes);
        assert_eq!(calls.load(Ordering::SeqCst), 0);
        assert!(!forbidden.exists());
        assert!(root.is_dir());
        assert_eq!(std::fs::read_dir(&trace).unwrap().count(), 1);
        assert_eq!(std::fs::read_dir(&container).unwrap().count(), 1);
        fn inspect(path: &std::path::Path, root: &std::path::Path) -> usize {
            let mut files = 0;
            for item in std::fs::read_dir(path).unwrap() { let item = item.unwrap(); let path = item.path(); assert!(path.starts_with(root)); assert!(!item.file_type().unwrap().is_symlink()); if path.is_dir() { files += inspect(&path, root); } else { files += 1; } }
            files
        }
        assert!(inspect(&root, &root) > 0);
    }
    #[test]
    fn none_invokes_unchanged_production_resolver_once_on_synthetic_parent() {
        let trace = fixture();
        let parent = trace.join("SYNTH-production-parent");
        let calls = Arc::new(AtomicUsize::new(0));
        let app = SyntheticApp { parent: parent.clone(), calls: calls.clone(), refuse: false };
        assert_eq!(live_resolver(None, app)().unwrap(), parent.join("history-v1"));
        assert_eq!(calls.load(Ordering::SeqCst), 1);
        assert!(parent.is_dir());
        assert!(!parent.join("history-v1").exists());
    }
    #[test]
    fn rejected_private_store_never_falls_back_to_production() {
        let trace = fixture();
        let root = trace.join("occupied-leaf");
        std::fs::write(&root, b"SYNTH existing file").unwrap();
        let forbidden = trace.join("FORBIDDEN-production");
        let calls = Arc::new(AtomicUsize::new(0));
        let app = SyntheticApp { parent: forbidden.clone(), calls: calls.clone(), refuse: true };
        let runtime = Runtime::start(live_resolver(Some(root.clone()), app), || TimestampInput::UnixMillis(1234)).unwrap();
        assert!(runtime.request(Request::Stats).unwrap().wait().is_err());
        assert!(runtime.status().initialization_error.is_some());
        assert_eq!(calls.load(Ordering::SeqCst), 0);
        assert!(!forbidden.exists());
        assert_eq!(std::fs::read(root).unwrap(), b"SYNTH existing file");
    }
}
'''
    adapter = (SRC / 'history_adapter.rs').read_text(encoding='utf-8')
    helper = adapter.split('fn private_store_root(', 1)[1].split('\n#[cfg(not(test))]', 1)[0]
    code = code.replace('    // Exact live helper is injected below alongside the live resolver body.', '    fn private_store_root(' + helper)
    (harness / 'lib.rs').write_text(code, encoding='utf-8')
    (harness / 'Cargo.toml').write_text('[package]\nname="private-history-resolver-harness"\nversion="0.0.0"\nedition="2021"\n[workspace]\n[dependencies]\nserde={version="1",features=["derive"]}\nserde_json="1"\npng="0.17"\n[lib]\npath="lib.rs"\n', encoding='utf-8')
    print(harness)


if __name__ == '__main__':
    import sys
    if sys.argv[1:] == ['--generate-harness']:
        generate_harness()
    else:
        unittest.main()
