"""Mémoire au repos de PromptShot (cahier des charges §4 : < 150 Mo).

Mesure : ensemble de travail PRIVÉ (colonne « Mémoire » du Gestionnaire des tâches), additionné sur le
processus principal et tous ses descendants WebView2. Indépendant de la langue de Windows.

  python mem.py [chemin\\promptshot.exe] [secondes d'attente]
"""
import ctypes, json, subprocess, sys, time
from ctypes import wintypes
from pathlib import Path

EXE = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).parent.parent / "src-tauri/target/release/promptshot.exe"
WAIT = float(sys.argv[2]) if len(sys.argv) > 2 else 15
k32, psapi = ctypes.windll.kernel32, ctypes.windll.psapi


class PMC2(ctypes.Structure):  # PROCESS_MEMORY_COUNTERS_EX2
    _fields_ = [("cb", wintypes.DWORD), ("PageFaultCount", wintypes.DWORD)] + \
               [(n, ctypes.c_size_t) for n in ("PeakWorkingSetSize", "WorkingSetSize", "QuotaPeakPagedPoolUsage",
                "QuotaPagedPoolUsage", "QuotaPeakNonPagedPoolUsage", "QuotaNonPagedPoolUsage", "PagefileUsage",
                "PeakPagefileUsage", "PrivateUsage", "PrivateWorkingSetSize", "SharedCommitUsage")]


class PE32(ctypes.Structure):
    _fields_ = [("dwSize", wintypes.DWORD), ("cntUsage", wintypes.DWORD), ("th32ProcessID", wintypes.DWORD),
                ("th32DefaultHeapID", ctypes.c_void_p), ("th32ModuleID", wintypes.DWORD), ("cntThreads", wintypes.DWORD),
                ("th32ParentProcessID", wintypes.DWORD), ("pcPriClassBase", ctypes.c_long), ("dwFlags", wintypes.DWORD),
                ("szExeFile", ctypes.c_wchar * 260)]


def tree(root):
    k32.CreateToolhelp32Snapshot.restype = ctypes.c_void_p
    snap = ctypes.c_void_p(k32.CreateToolhelp32Snapshot(2, 0))
    pe = PE32(); pe.dwSize = ctypes.sizeof(PE32); allp = []
    ok = k32.Process32FirstW(snap, ctypes.byref(pe))
    while ok:
        allp.append((pe.th32ProcessID, pe.th32ParentProcessID, pe.szExeFile))
        ok = k32.Process32NextW(snap, ctypes.byref(pe))
    k32.CloseHandle(snap)
    out, todo = [], [root]
    while todo:
        pid = todo.pop()
        for p, pp, name in allp:
            if p == pid and (p, name) not in [(o[0], o[1]) for o in out]:
                out.append((p, name))
            if pp == pid and p != pid:
                todo.append(p)
    return out


def mem(pid):
    h = k32.OpenProcess(0x1000 | 0x0010, False, pid)  # QUERY_LIMITED_INFORMATION | VM_READ
    c = PMC2(); c.cb = ctypes.sizeof(PMC2)
    ok = h and psapi.GetProcessMemoryInfo(h, ctypes.byref(c), c.cb)
    if h: k32.CloseHandle(h)
    return (c.PrivateWorkingSetSize, c.WorkingSetSize) if ok else (0, 0)


subprocess.run(["taskkill", "/F", "/IM", EXE.name], capture_output=True)
p = subprocess.Popen([str(EXE)])
time.sleep(WAIT)
rows = [(pid, name, *mem(pid)) for pid, name in tree(p.pid)]
total = sum(r[2] for r in rows)
for pid, name, priv, ws in rows:
    print(f"{pid:>7} {name:<28} privé {priv / 2**20:6.1f} Mo   ws {ws / 2**20:6.1f} Mo")
print(json.dumps({"processus": len(rows), "prive_total_mo": round(total / 2**20, 1), "objectif_mo": 150,
                  "ok": total / 2**20 < 150}))
p.kill()
subprocess.run(["taskkill", "/F", "/IM", EXE.name], capture_output=True)
