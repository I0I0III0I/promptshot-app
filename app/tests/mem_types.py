"""Mémoire privée par type de processus WebView2 (diagnostic). Usage : python mem_types.py [args WebView2]"""
import os, subprocess, sys, time
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
import importlib.util
spec = importlib.util.spec_from_file_location("m", Path(__file__).parent / "mem.py")

EXE = Path(__file__).parent.parent / "src-tauri/target/release/promptshot.exe"
env = dict(os.environ)
if len(sys.argv) > 1:
    env["WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS"] = " ".join(sys.argv[1:])
subprocess.run(["taskkill", "/F", "/IM", EXE.name], capture_output=True)
p = subprocess.Popen([str(EXE)], env=env)
time.sleep(20)
ps = subprocess.run(["powershell", "-NoProfile", "-Command",
    f"function D($i){{Get-CimInstance Win32_Process -Filter \"ParentProcessId=$i\" | % {{$_; D $_.ProcessId}}}}; "
    f"D {p.pid} | % {{ $t = if ($_.CommandLine -match '--type=([a-z-]+)') {{$Matches[1]}} else {{'browser'}}; "
    f"\"$($_.ProcessId) $t\" }}"], capture_output=True, text=True).stdout.split("\n")
types = {int(l.split()[0]): l.split()[1] for l in ps if l.strip()}
sys.argv = [sys.argv[0]]
import ctypes
m = importlib.util.module_from_spec(spec)
# réutilise uniquement les fonctions de mesure de mem.py
src = (Path(__file__).parent / "mem.py").read_text(encoding="utf-8").split("subprocess.run([\"taskkill\"")[0]
exec(compile(src, "mem.py", "exec"), m.__dict__)
tot = 0
for pid, name in m.tree(p.pid):
    priv = m.mem(pid)[0] / 2**20; tot += priv
    print(f"{pid:>7} {types.get(pid, 'principal'):<18} {priv:6.1f} Mo")
print(f"TOTAL {tot:.1f} Mo  (args: {env.get('WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS', '-')})")
p.kill(); subprocess.run(["taskkill", "/F", "/IM", EXE.name], capture_output=True)
