"""Private API contracts; no app or children launched."""
import inspect, unittest
import sender_broker as S
class Capabilities(unittest.TestCase):
    def test_explicit_allowlist(self):
        self.assertIn('inherited_handles', inspect.signature(getattr(S,'run_owned_inert',S.run)).parameters)
    def test_suspended_pid_binding(self):
        self.assertIn('before_resume', inspect.signature(getattr(S,'run_owned_inert',S.run)).parameters)
    def test_sender_pre_resume_transport(self):
        p=inspect.signature(getattr(S,'run_owned_inert',S.run)).parameters
        self.assertTrue({'env','before_resume','after_resume','timeout_s'} <= p.keys())
if __name__=='__main__': unittest.main(verbosity=2)
