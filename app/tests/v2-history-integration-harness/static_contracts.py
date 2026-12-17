"""Offline structural contracts; never import/run the product or resolve data dirs."""
from pathlib import Path
import unittest
ROOT=Path(__file__).resolve().parents[3]
SRC=ROOT/'app/src-tauri/src'
class IntegrationContracts(unittest.TestCase):
    def test_capture_has_one_history_hook_with_shared_timestamp(self):
        text=(SRC/'quick.rs').read_text(encoding='utf-8')
        push=text.split('pub fn push(',1)[1].split('fn remember_closed',1)[0]
        self.assertEqual(text.count('history_adapter::capture('),1)
        self.assertIn('let at = SystemTime::now();',push)
        self.assertIn('capture(app, id, at, mode, &png, &thumb)',push)
        self.assertIn('w, h, at, mode, saved: None',push)
        restore=text.split('pub(crate) fn restore_history_snapshot(',1)[1].split('fn remember_closed',1)[0]
        self.assertNotIn('history_adapter::capture',restore)
        self.assertNotIn('Store::add',restore)
        self.assertNotIn('.pshot',restore)
    def test_only_production_initialization_resolves_data_root(self):
        adapter=(SRC/'history_adapter.rs').read_text(encoding='utf-8')
        self.assertEqual(adapter.count('.app_local_data_dir()'),1)
        production=adapter.split('#[cfg(not(test))]',1)[1].split('#[cfg(test)]',1)[0]
        self.assertIn('.app_local_data_dir()',production)
        self.assertIn('join("history-v1")',production)
        self.assertNotIn('var_os(',adapter)
        self.assertNotIn('register_uri_scheme_protocol',adapter)
        for signature in ['history_list_page','history_read','history_delete','history_stats','history_restore','history_status']:
            body=adapter.split('fn '+signature+'(',1)[1].split('\n}',1)[0]
            self.assertIn('rt::authorize(window.label())?',body)
            self.assertNotIn('PathBuf',body)
        lib=(SRC/'lib.rs').read_text(encoding='utf-8')
        self.assertEqual(lib.count('history_adapter::initialize(app.handle(), private_history_root)'),1)
        for command in ['history_list_page','history_read','history_restore','history_delete','history_stats','history_status']:
            self.assertIn('history_adapter::'+command+',',lib)
if __name__=='__main__': unittest.main()
