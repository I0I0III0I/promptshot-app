"""Final native protocol, deliberately no app launch entry point.
Only the owning process wrapper may call seal() after retaining original HANDLE
wait / Job proof. JSON/disk SHA is never adopted as new authority. Product
candidate + source must be frozen before seeding. A/B traces exist but each
webview-data/diagnostic child MUST be reserved by the unchanged app guard.
"""
from pathlib import Path
from hashlib import sha256
from dataclasses import dataclass
import json, os, time

class Refused(RuntimeError): pass

def digest(data): return sha256(data).hexdigest()
def require(value, reason):
    if not value: raise Refused(reason)

def exit_ok(proof, generation):
    require(proof.get('generation')==generation and proof.get('original_handle_wait') is True
            and proof.get('job_assigned_before_resume') is True and proof.get('job_active')==0
            and proof.get('exit_code')==0 and proof.get('pid',0)>0
            and proof.get('creation_filetime',0)>0,'original owner exit required')

@dataclass(frozen=True)
class Frozen:
    source: dict
    candidate_sha256: str

class NativeHistoryPlan:
    """Own one run; never reuse a trace or rebase a freeze on current bytes.

    Not a process controller: transport(process...) requires the existing owned
    suspended-before-Job wrapper and explicit STARTUPINFOEX handle allowlist.
    This class prepares payloads; it does not attest that a process ran.
    """
    def __init__(self, root: Path, candidate: Path, source_paths):
        self.root=root.resolve(); self.candidate=candidate.resolve()
        self.paths=tuple(Path(p).resolve() for p in source_paths)
        self.frozen=Frozen({str(p.relative_to(self.root)).replace('\\','/'):digest(p.read_bytes()) for p in self.paths},digest(self.candidate.read_bytes()))
        self.started=time.monotonic();self.seals={};self.exits={};self.used=set()
        anchor=self.root/'app/tests/out';require(anchor.is_dir(),'source anchor')
        self.run=anchor/f'v2-handoff-{os.getpid()}-{time.time_ns()}';self.run.mkdir()
        for g in ('A','B'): (self.run/g).mkdir()
        (self.run/'shared-history').mkdir()
        self.seed_bytes=None
    def fresh(self):
        require(time.monotonic()-self.started<=120,'campaign deadline; no rebase')
        require(self.frozen.candidate_sha256==digest(self.candidate.read_bytes()),'candidate drift')
        require(all(self.frozen.source[str(p.relative_to(self.root)).replace('\\','/')]==digest(p.read_bytes()) for p in self.paths),'source drift')
    def seal_seed(self, manifest_bytes, original_exit):
        self.fresh();require(self.seed_bytes is None,'seed replay');exit_ok(original_exit,'S')
        m=json.loads(manifest_bytes)
        require(m['seeder_exit']==original_exit and m['closed_parent_readback'] is True,'independent closed Store readback')
        require(m['source']==self.frozen.source,'seed source freeze')
        require(Path(m['root']['path'])==self.run/'shared-history/history-v1','derived physical root')
        require(len(m['ids'])==3 and len(set(m['ids']))==3,'expired/live/future seed IDs')
        self.seed_bytes=bytes(manifest_bytes);self.seed=m
    def issue(self,g,recipient_pid):
        self.fresh();require(g in ('A','B') and g not in self.seals and self.seed_bytes is not None,'one issue per generation')
        require(g=='A' and not self.exits or g=='B' and set(self.exits)=={'A'},'prior owner must have exited')
        require(recipient_pid>0,'original suspended recipient PID')
        trace=self.run/g
        # App prepare(), not the controller, reserves these fresh children.
        require(not (trace/'webview-data').exists() and not (trace/'diagnostic').exists(),'fresh profile reservation required')
        predecessor=self.seed_bytes if g=='A' else self.exits['A']
        receipt=dict(version=1,run=str(self.run),generation=g,trace=str(trace),udf=str(trace/'webview-data'),nonce=f'{g}-{time.time_ns()}',issued_ms=time.time_ns()//1000000,source=self.frozen.source,candidate_sha256=self.frozen.candidate_sha256,root=self.seed['root'],manifest_sha256=digest(self.seed_bytes),predecessor=digest(predecessor))
        b=json.dumps(receipt,separators=(',',':')).encode();self.seals[g]=digest(b)
        target=trace/'handoff';target.mkdir();dst=target/'receipt.json'
        with dst.open('xb') as f:f.write(b);f.flush();os.fsync(f.fileno())
        require(dst.read_bytes()==b,'handoff readback')
        # Owner pipe carries this; never put authority in a root/SHA env variable.
        return json.dumps(dict(recipient_pid=recipient_pid,receipt=list(b),sealed_sha256=self.seals[g],predecessor=list(predecessor)),separators=(',',':')).encode()
    def complete(self,g,original_exit):
        self.fresh();require(g in self.seals and g not in self.exits,'completion ordering');exit_ok(original_exit,g)
        require((self.run/g/'consumed').read_text()==self.seals[g],'actual runtime consumption required')
        b=json.dumps(original_exit,separators=(',',':')).encode()
        target=self.run/g/'exit';target.mkdir()
        with (target/'receipt.json').open('xb') as f:f.write(b);f.flush();os.fsync(f.fileno())
        require((target/'receipt.json').read_bytes()==b,'exit readback');self.exits[g]=b
