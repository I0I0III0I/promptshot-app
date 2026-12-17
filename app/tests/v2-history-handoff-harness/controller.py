"""Diagnostic controller only; no top-level process/filesystem actions."""
from pathlib import PureWindowsPath
class Blocked(RuntimeError): pass

def validate_restart(first, exit_receipt, second, owned_run):
    def require(condition, reason):
        if not condition: raise Blocked(reason)
    def owned(value):
        require(isinstance(value,str) and not any(x in ('.','..') for x in value.replace('/','\\').split('\\')), 'lexical path')
        p=PureWindowsPath(value); root=PureWindowsPath(owned_run)
        require(p.is_absolute() and p.is_relative_to(root) and p!=root, 'outside owned run')
        return p
    a,b=first,second
    for key in ('history_root','root_volume','root_index','store_id','candidate_sha256','source_sha256'):
        require(a[key]==b[key], 'persistent binding '+key)
    for key in ('trace','udf','nonce','pid'):
        require(a[key]!=b[key], 'fresh generation '+key)
    require(a['generation']=='A' and b['generation']=='B', 'generation order')
    root=PureWindowsPath(owned_run)
    for record,generation in ((a,'A'),(b,'B')):
        require(owned(record['trace'])==root/generation, 'trace plan')
        require(owned(record['udf'])==root/generation/'webview-data', 'UDF plan')
        require(owned(record['history_root'])==root/'shared-history'/'history-v1', 'root plan')
        require(record['sealed_sha256']==record['admitted_sha256'] and record['consumed'] is True, 'sealed/consumed authority')
    e=exit_receipt
    require(e['pid']==a['pid'] and e['filetime']==a['filetime'], 'original process identity')
    require(e['original_handle_wait'] is True and e['job_assigned_before_resume'] is True and e['job_active']==0 and e['exit_code']==0, 'owner completion')
    require(a['ready_ns']<e['waited_ns']<b['ready_ns'], 'monotone non-overlap')

