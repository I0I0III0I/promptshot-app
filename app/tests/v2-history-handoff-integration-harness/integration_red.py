"""Executable RED gate for actual guarded application wiring, not native QA."""
from pathlib import Path
root = Path(__file__).resolve().parents[3]
lib = (root/'app/src-tauri/src/lib.rs').read_text(encoding='utf8')
witness = (root/'app/src-tauri/src/history_witness.rs').read_text(encoding='utf8')
assert 'mod test_history_handoff;' in lib, 'missing actual application handoff module'
assert 'test_history_handoff::prepare' in lib, 'missing pre-builder admission'
assert 'test_history_handoff::attested_root' in witness, 'missing actor retained-HANDLE validation'
print('actual application guarded wiring present; NOT native qualification')
