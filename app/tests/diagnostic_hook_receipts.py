"""Private diagnostic hook collector. Never accepts trace-root or .tmp fallbacks."""
from pathlib import Path
import json, os

def normalized(path):
    return os.path.normcase(os.path.abspath(str(path).removeprefix('\\\\?\\')))

def receive(trace, name, pid, since_ns, *, actor_witness, required=False, stderr=b''):
    trace = Path(trace)
    # Any failed/partial failure witness rejects even an earlier valid success.
    # If filesystem IO refused the witness, the owner must supply retained stderr.
    if (trace/'diagnostic'/'session.failed').exists() or b'DIAGNOSTIC_SESSION_FAILED' in stderr or b'DIAGNOSTIC_FAILURE_RECEIPT_MISSING' in stderr:
        raise ValueError('diagnostic session FAILED; inspect failure witness/stderr')
    if not actor_witness or actor_witness.get('app_pid') != pid or actor_witness.get('source') != 'retained_store_root_handle' or normalized(actor_witness.get('run_id','')) != normalized(trace):
        raise ValueError('effective actor witness missing/stale')
    child = trace/'diagnostic'
    witness = child/'session.witness'
    if not witness.is_file():
        raise ValueError('diagnostic witness missing')
    lines = witness.read_text(encoding='utf-8').splitlines()
    if len(lines) != 2 or lines[0] != str(pid) or normalized(lines[1]) != normalized(trace):
        raise ValueError('diagnostic witness stale/mismatched')
    if Path(name).name != name or name.endswith('.tmp'):
        raise ValueError('diagnostic leaf refused')
    final = child/name
    try:
        if final.stat().st_mtime_ns < since_ns:
            if required: raise ValueError('required diagnostic receipt missing or stale')
            return None
        return json.loads(final.read_text(encoding='utf-8'))
    except FileNotFoundError:
        if required: raise ValueError('required diagnostic receipt missing')
        return None
