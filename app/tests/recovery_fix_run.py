"""Run direct commands and preserve complete stdout, stderr and exit codes."""
import json, subprocess, sys
from pathlib import Path
root = Path(__file__).resolve().parents[1]
out = root / 'tests/out/v3-recovery-fix'
out.mkdir(parents=True, exist_ok=True)
name, *command = sys.argv[1:]
cwd = root / 'src-tauri' if command[0] == 'cargo' else root
result = subprocess.run(command, cwd=cwd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
(out / (name + '.log')).write_bytes(result.stdout)
record = {'command': command, 'cwd': str(cwd), 'exit_code': result.returncode}
(out / (name + '.json')).write_text(json.dumps(record, indent=2), encoding='utf-8')
print(json.dumps(record))
print(result.stdout.decode('utf-8', errors='replace')[-14000:])
sys.exit(result.returncode)
