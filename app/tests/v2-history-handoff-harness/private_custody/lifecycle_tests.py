import unittest, types
import sender_broker as S
class API:
    def __init__(self, fail=''): self.events=[]; self.fail=fail; self.owned=[]; self.transport=types.SimpleNamespace(parent_identity=(10,11,'parent'))
    def op(self,n):
        self.events.append(n)
        if self.fail==n: raise RuntimeError('injected '+n)
    def authorize(self,c): self.op('authorize')
    def validate(self,h):
        self.op('validate')
        if h!=(21,22): raise ValueError('invalid, duplicate, foreign, or rights')
    def create_job(self): self.op('create_job');self.owned.append(31);return 31
    def spawn(self,*a,**k): self.op('spawn'); return types.SimpleNamespace(_handle=41,thread=42,pid=50)
    def identity(self,h): self.op('identity');return (50,51,'inert.exe')
    def image_sha(self,p): return 'a'*64
    def close_child_duplicates(self): self.op('close_duplicates')
    def assign_job(self,*a): self.op('assign')
    def membership(self,*a): self.op('membership')
    def resume_thread(self,p): self.op('resume')
    def wait_dead(self,*a): self.op('wait')
    def exit_code(self,*a): self.op('exit_code');return 0
    def stop_job(self,*a): self.op('stop_job')
    def terminate(self,*a): self.op('terminate')
    def alive(self,*a): return True
    def job_active(self,*a): self.op('empty');return 0
    def close_process(self,p): self.op('close_process')
    def close_thread(self,p): self.op('close_thread')
    def close(self,j): self.op('close_job');self.owned.remove(j)
    def close_transport(self): self.op('close_transport')
    def join_writer(self,*a): self.op('join_writer')
class Lifecycle(unittest.TestCase):
    def call(self,api,before=None,publish=None,handles=(21,22),after=None):
        def bind(ctx):
            api.op('before');self.assertEqual(ctx.identity,(50,51,'inert.exe'));self.assertEqual(ctx.process._handle,41)
            if before: before(ctx)
        return S.run_owned_inert(api,['inert.exe'],publish or (lambda r:api.op('publish')),env={'GENERATION':'A'},inherited_handles=handles,before_resume=bind,after_resume=after or (lambda ctx:api.op('after')),timeout_s=1)
    def test_order_and_actual_completion(self):
        a=API();r=self.call(a)
        for x,y in [('assign','before'),('membership','before'),('before','resume'),('resume','after'),('close_transport','publish'),('close_job','publish')]:self.assertLess(a.events.index(x),a.events.index(y))
        self.assertTrue(r['cleanup_ok']);self.assertEqual(r['creation_filetime'],51)
    def test_callback_failure_never_resumes(self):
        a=API()
        with self.assertRaisesRegex(ValueError,'bind'):self.call(a,before=lambda c:(_ for _ in ()).throw(ValueError('bind')))
        self.assertNotIn('resume',a.events);self.assertIn('terminate',a.events);self.assertIn('close_job',a.events);self.assertIn('close_transport',a.events)
    def test_duplicate_foreign_and_bad_rights_refuse_before_create(self):
        for h in [(21,21),(21,99),(21,),(-1,22),(21,23)]:
            a=API()
            with self.assertRaises(ValueError):self.call(a,handles=h)
            self.assertNotIn('spawn',a.events);self.assertIn('close_transport',a.events)
    def test_fault_matrix_independent_cleanup(self):
        for stage in ['authorize','validate','create_job','spawn','identity','close_duplicates','assign','membership','resume','wait','exit_code','join_writer','stop_job','empty','close_process','close_thread','close_job','close_transport']:
            with self.subTest(stage=stage):
                a=API(stage)
                with self.assertRaisesRegex(RuntimeError,'injected|cleanup'):self.call(a)
                self.assertIn('close_transport',a.events); self.assertIn('publish',a.events)
                if 'spawn' in a.events and stage!='spawn':self.assertIn('close_process',a.events);self.assertIn('close_thread',a.events)
    def test_primary_error_survives_publication_failure(self):
        a=API()
        with self.assertRaisesRegex(ValueError,'primary') as cm:self.call(a,before=lambda c:(_ for _ in ()).throw(ValueError('primary')),publish=lambda r:(_ for _ in ()).throw(OSError('publication')))
        self.assertTrue(any('publication' in n for n in cm.exception.__notes__))
    def test_no_false_cleanup_receipt_on_close_failure(self):
        a=API('close_process');got=[]
        with self.assertRaises(RuntimeError):self.call(a,publish=got.append)
        self.assertFalse(got[0]['cleanup_ok']);self.assertIn('close_job',a.events)
if __name__=='__main__':unittest.main(verbosity=2)
