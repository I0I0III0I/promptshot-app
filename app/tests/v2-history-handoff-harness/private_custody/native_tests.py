"""Real native HANDLE validation/closure; never starts any process."""
import ctypes as C
from ctypes import wintypes as W
import unittest
import native as N
class Handles(unittest.TestCase):
    def setUp(self):self.a=N.Native(N.digest(N.FIXTURE));self.handles=tuple(self.a.owned)
    def tearDown(self):self.a.close_transport();self.assertEqual(self.a.owned,[])
    def test_exact_roles_rights_and_flags(self):
        a=self.a;a.validate((a.child_read,a.child_parent));self.assertEqual(a.rights(a.child_parent),0x101000);self.assertFalse(a.rights(a.child_read)&2)
        self.assertEqual(C.sizeof(N.SI),104);self.assertEqual(C.sizeof(N.SIX),112);self.assertEqual(C.sizeof(N.PI),24)
    def test_nonpipe_even_if_role_table_corrupted(self):
        a=self.a;old=a.child_read;a.child_read=a.sentinel;a.roles={a.sentinel:'read_pipe',a.child_parent:'parent_query_sync'}
        try:
            with self.assertRaisesRegex(ValueError,'not pipe'):a.validate((a.sentinel,a.child_parent))
        finally:a.child_read=old
    def test_duplicates_foreign_pseudo_refuse(self):
        a=self.a
        for hs in [(a.child_read,a.child_read),(a.child_read,a.sentinel),(-1,a.child_parent),(a.child_read,0)]:
            with self.assertRaises(ValueError):a.validate(hs)
    def test_noninheritable_refused(self):
        a=self.a;a.checked(a.k.SetHandleInformation(a.child_read,1,0))
        with self.assertRaises(ValueError):a.validate((a.child_read,a.child_parent))
    def test_stale_handle_refused(self):
        a=self.a;a.close(a.child_read)
        with self.assertRaises(OSError):a.validate((a.child_read,a.child_parent))
    def test_bad_rights_native_rejected(self):
        a=self.a;original=a.child_parent
        broad=a.duplicate(a.parent,0x1000,0);a.child_parent=broad;a.roles={a.child_read:'read_pipe',broad:'parent_query_sync'}
        try:
            with self.assertRaises(ValueError):a.validate((a.child_read,broad))
        finally:a.close(broad);a.child_parent=original
    def test_app_and_arbitrary_executable_unconditionally_refused(self):
        for exe in ['PromptShot.exe',str(N.HERE.parents[2]/'src-tauri/target/release/promptshot.exe'),'C:/Windows/System32/notepad.exe']:
            with self.assertRaises(PermissionError):self.a.authorize([exe])
    def test_image_pin_and_all_transport_closed(self):
        a=self.a
        h=a.k.CreateFileW(str(N.FIXTURE),0x40000000,7,None,3,0,None)
        self.assertEqual(h,C.c_void_p(-1).value);self.assertEqual(C.get_last_error(),32)
        a.close_transport()
        for h in self.handles:
            f=W.DWORD();self.assertFalse(a.k.GetHandleInformation(h,C.byref(f)))
        h=a.k.CreateFileW(str(N.FIXTURE),0x40000000,7,None,3,0,None)
        self.assertNotEqual(h,C.c_void_p(-1).value);a.checked(a.k.CloseHandle(h))
    def test_single_use_writer_join_actual(self):
        a=self.a;a.send(b'bounded-inert-fixture');a.join_writer(1);self.assertEqual(a.writer_count,21)
        with self.assertRaises(ValueError):a.send(b'replay')
    def test_payload_bound_refusal_no_thread(self):
        with self.assertRaises(ValueError):self.a.send(b'x'*65537)
        self.assertIsNone(self.a.writer)
    def test_real_job_and_pins_cleaned_on_injected_precreate_failure(self):
        from sender_broker import run_owned_inert
        a=self.a;receipts=[]
        def refuse(*args,**kwargs):raise RuntimeError('unit injected create refusal; no child')
        with self.assertRaisesRegex(RuntimeError,'unit injected create'):
            run_owned_inert(a,[str(N.FIXTURE)],receipts.append,env={'GENERATION':'UNIT'},inherited_handles=(a.child_read,a.child_parent),before_resume=lambda c:None,after_resume=lambda c:None,popen=refuse)
        self.assertTrue(receipts[0]['cleanup_ok']);self.assertEqual(receipts[0]['job_active'],0);self.assertFalse(receipts[0]['original_handle_wait']);self.assertEqual(a.owned,[])
if __name__=='__main__':unittest.main(verbosity=2)
