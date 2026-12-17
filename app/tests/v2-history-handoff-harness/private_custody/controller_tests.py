"""Explicit protocol doubles only; never represents mock receipts as native proof."""
import tempfile,unittest,types
from pathlib import Path
import controller as C
from plan import NativeHistoryPlan
class Flow(unittest.TestCase):
 def test_burn_precedes_failed_payload_no_retry(self):
  with tempfile.TemporaryDirectory(prefix='unit-burn-',dir=C.OUT) as tmp:
   p=NativeHistoryPlan.__new__(NativeHistoryPlan);p.run=Path(tmp);(p.run/'A').mkdir();p.used=set()
   p.fresh=lambda:(_ for _ in ()).throw(RuntimeError('unit drift'))
   with self.assertRaisesRegex(RuntimeError,'unit drift'):p.issue('A',44)
   self.assertTrue((p.run/'A/issue-burn.json').is_file())
   with self.assertRaisesRegex(RuntimeError,'burned'):p.issue('A',44)
 def test_exact_flow_and_stop_at_every_boundary(self):
  for fault in [None,'S','R','seal','A','completeA','B','completeB']:
   with self.subTest(fault=fault),tempfile.TemporaryDirectory(prefix='unit-flow-',dir=C.OUT) as tmp:
    events=[]
    def hit(stage):
     events.append(stage)
     if stage==fault:raise ValueError('unit fault '+stage)
    p=types.SimpleNamespace(run=Path(tmp),seal_seed=lambda *a:hit('seal'),complete=lambda g,*a:hit('complete'+g))
    def launch(plan,g):
     hit(g)
     return {'UNIT_DOUBLE_NOT_NATIVE':True},{'extra':{'seed':{'UNIT_DOUBLE_NOT_NATIVE':True},'independent_store_readback':True}}
    if fault:
     with self.assertRaisesRegex(ValueError,'unit fault'):C.flow(p,launch)
     self.assertEqual(events[-1],fault)
     if fault not in ('B','completeB'):self.assertNotIn('B',events)
    else:
     result=C.flow(p,launch);self.assertEqual(events,['S','R','seal','A','completeA','B','completeB']);self.assertFalse(result['native_authorized'])
 def test_independent_reader_refusal_never_seals_or_launches_A(self):
  with tempfile.TemporaryDirectory(prefix='unit-reader-',dir=C.OUT) as tmp:
   events=[];p=types.SimpleNamespace(run=Path(tmp))
   def launch(plan,g):events.append(g);return {},{'extra':{'independent_store_readback':False}}
   with self.assertRaisesRegex(RuntimeError,'closed independent'):C.flow(p,launch)
   self.assertEqual(events,['S','R']);self.assertFalse((p.run/'seed-manifest').exists())
if __name__=='__main__':unittest.main(verbosity=2)
