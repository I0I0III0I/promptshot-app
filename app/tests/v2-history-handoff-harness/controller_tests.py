"""AST executes the actual controller functions; filesystem/Win32-free doubles."""
import ast, copy, unittest
from pathlib import Path, PureWindowsPath
p=Path(__file__).with_name('controller.py')
namespace={'PureWindowsPath':PureWindowsPath}
tree=ast.parse(p.read_text())
exec(compile(ast.Module(body=[x for x in tree.body if isinstance(x,(ast.FunctionDef,ast.ClassDef))],type_ignores=[]),str(p),'exec'),namespace)
validate=namespace['validate_restart']; Blocked=namespace['Blocked']
class Contracts(unittest.TestCase):
    def setUp(self):
        self.owned_run=r'C:\source\app\tests\out\owned'
        self.a=dict(trace=self.owned_run+r'\A',udf=self.owned_run+r'\A\webview-data',history_root=self.owned_run+r'\shared-history\history-v1',root_volume=1,root_index=2,store_id='a'*32,candidate_sha256='c'*64,source_sha256='d'*64,generation='A',pid=12,filetime=20,ready_ns=40,nonce='a',sealed_sha256='e'*64,admitted_sha256='e'*64,consumed=True)
        self.b={**self.a,'trace':self.owned_run+r'\B','udf':self.owned_run+r'\B\webview-data','generation':'B','pid':13,'filetime':21,'ready_ns':90,'nonce':'b'}
        self.exit=dict(pid=12,filetime=20,original_handle_wait=True,job_active=0,exit_code=0,waited_ns=50,job_assigned_before_resume=True)
    def test_positive_fresh_profiles(self): validate(self.a,self.exit,self.b,self.owned_run)
    def test_negative_boundaries(self):
        cases=[('history_root',self.owned_run+r'\foreign\history-v1'),('root_volume',9),('root_index',8),('store_id','b'*32),('candidate_sha256','f'*64),('source_sha256','f'*64),('trace',self.a['trace']),('udf',self.a['udf']),('trace',r'C:\outside\B'),('trace',self.owned_run+r'\..\B'),('generation','C'),('pid',12),('nonce','a'),('ready_ns',49),('admitted_sha256','0'*64),('consumed',False)]
        for key,value in cases:
            with self.subTest(key=key,value=value):
                b={**self.b,key:value}
                with self.assertRaises(Blocked): validate(self.a,self.exit,b,self.owned_run)
        for key,value in [('pid',99),('filetime',99),('original_handle_wait',False),('job_active',1),('exit_code',1),('job_assigned_before_resume',False),('waited_ns',91)]:
            with self.subTest(exit_key=key):
                with self.assertRaises(Blocked):validate(self.a,{**self.exit,key:value},self.b,self.owned_run)
if __name__=='__main__':unittest.main()
