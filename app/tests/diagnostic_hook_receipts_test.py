"""Offline receipt consumer regressions; no app/native launch."""
import importlib.util, json, os, tempfile, unittest
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
spec=importlib.util.spec_from_file_location('receipts',Path(__file__).with_name('diagnostic_hook_receipts.py'))
assert spec is not None and spec.loader is not None
receipts=importlib.util.module_from_spec(spec); spec.loader.exec_module(receipts)
class DiagnosticHealthTests(unittest.TestCase):
 def setUp(self):
  self.tmp=tempfile.TemporaryDirectory(dir=ROOT/'tests/out/v2-diagnostic-noabort-fix'); self.trace=Path(self.tmp.name)
  self.child=self.trace/'diagnostic'; self.child.mkdir(); self.pid=123
  (self.child/'session.witness').write_text(f'{self.pid}\n{self.trace}\n',encoding='utf-8')
  self.actor={'app_pid':self.pid,'source':'retained_store_root_handle','run_id':str(self.trace)}
  (self.child/'ready.json').write_text('{"ok":true}',encoding='utf-8')
 def tearDown(self): self.tmp.cleanup()
 def receive(self): return receipts.receive(self.trace,'ready.json',self.pid,0,actor_witness=self.actor)
 def test_failure_witness_overrides_existing_success(self):
  (self.child/'session.failed').write_bytes(b'DIAGNOSTIC_SESSION_FAILED SYNTH')
  with self.assertRaisesRegex(ValueError,'diagnostic session FAILED'): self.receive()
 def test_partial_failure_receipt_also_fails_closed(self):
  (self.child/'session.failed').write_bytes(b'')
  with self.assertRaisesRegex(ValueError,'diagnostic session FAILED'): self.receive()
 def test_nominal_receipt_unchanged(self): self.assertEqual(self.receive(),{'ok':True})
 def test_missing_required_receipt_is_explicit_failure(self):
  (self.child/'ready.json').unlink()
  with self.assertRaisesRegex(ValueError,'required diagnostic receipt missing'):
   receipts.receive(self.trace,'ready.json',self.pid,0,actor_witness=self.actor,required=True)
 def test_stderr_failure_overrides_receipt_when_writer_refused(self):
  with self.assertRaisesRegex(ValueError,'diagnostic session FAILED'):
   receipts.receive(self.trace,'ready.json',self.pid,0,actor_witness=self.actor,stderr=b'DIAGNOSTIC_SESSION_FAILED SYNTH\nDIAGNOSTIC_FAILURE_RECEIPT_MISSING SYNTH')
 def test_missing_during_poll_is_not_success(self):
  (self.child/'ready.json').unlink(); self.assertIsNone(self.receive())
class SiblingPublicationTests(unittest.TestCase):
 def test_phase_errors_share_fallible_failure_recorder(self):
  source=(ROOT/'app/src-tauri/src/editor_phase.rs').read_text(encoding='utf-8')
  self.assertIn('crate::test_diagnostic::record_failure(&leaf, &error)',source)
  self.assertNotIn('eprintln!',source)

if __name__=='__main__': unittest.main(verbosity=2)
