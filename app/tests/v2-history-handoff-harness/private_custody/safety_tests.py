"""No children. Regression for active-writer retention after compounded faults."""
import unittest,types
from safe_native import Native
class Guard(unittest.TestCase):
 def test_active_writer_refuses_all_transport_closes(self):
  calls=[];a=types.SimpleNamespace(writer=types.SimpleNamespace(is_alive=lambda:True),transport_handles=(11,12),owned=[11,12],close=calls.append)
  with self.assertRaisesRegex(RuntimeError,'active writer'):Native.close_transport(a)
  self.assertEqual(calls,[]);self.assertEqual(a.owned,[11,12])
 def test_joined_writer_closes_independently(self):
  calls=[];owned=[11,12]
  def close(h):calls.append(h);owned.remove(h)
  a=types.SimpleNamespace(writer=types.SimpleNamespace(is_alive=lambda:False),transport_handles=(11,12),owned=owned,close=close)
  Native.close_transport(a);self.assertEqual(calls,[11,12]);self.assertEqual(owned,[])
 def test_no_writer_preserves_failure_and_attempts_next(self):
  calls=[];owned=[11,12]
  def close(h):
   calls.append(h)
   if h==11:raise OSError('unit close refused')
   owned.remove(h)
  a=types.SimpleNamespace(writer=None,transport_handles=(11,12),owned=owned,close=close)
  with self.assertRaisesRegex(RuntimeError,'transport closes'):Native.close_transport(a)
  self.assertEqual(calls,[11,12]);self.assertEqual(owned,[11])
if __name__=='__main__':unittest.main(verbosity=2)
