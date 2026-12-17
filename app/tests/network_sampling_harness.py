"""Bounded read-only TCP/UDP sampling around owned SYNTH native tests.
This is NOT packet/ETW tracing: short-lived endpoints between samples can be missed.
"""
import argparse
import ctypes
from ctypes import wintypes
import hashlib
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import time

DWORD=wintypes.DWORD
ip=ctypes.windll.iphlpapi
k32=ctypes.WinDLL('kernel32',use_last_error=True)
class TCP4(ctypes.Structure):
    _fields_=[(name,DWORD) for name in ('state','local','local_port','remote','remote_port','pid')]
class TCP6(ctypes.Structure):
    _fields_=[('local',ctypes.c_ubyte*16),('local_scope',DWORD),('local_port',DWORD),('remote',ctypes.c_ubyte*16),('remote_scope',DWORD),('remote_port',DWORD),('state',DWORD),('pid',DWORD)]
class UDP4(ctypes.Structure):
    _fields_=[(name,DWORD) for name in ('local','local_port','pid')]
class UDP6(ctypes.Structure):
    _fields_=[('local',ctypes.c_ubyte*16),('local_scope',DWORD),('local_port',DWORD),('pid',DWORD)]
class PE32(ctypes.Structure):
    _fields_=[('size',DWORD),('usage',DWORD),('pid',DWORD),('heap',ctypes.c_void_p),('module',DWORD),('threads',DWORD),('parent',DWORD),('priority',ctypes.c_long),('flags',DWORD),('name',wintypes.WCHAR*260)]
k32.GetSystemTimeAsFileTime.argtypes=[ctypes.POINTER(wintypes.FILETIME)]
k32.GetSystemTimeAsFileTime.restype=None
k32.CreateToolhelp32Snapshot.restype=wintypes.HANDLE
k32.CloseHandle.argtypes=[wintypes.HANDLE]
k32.Process32FirstW.argtypes=[wintypes.HANDLE,ctypes.POINTER(PE32)]
k32.Process32NextW.argtypes=[wintypes.HANDLE,ctypes.POINTER(PE32)]
k32.OpenProcess.argtypes=[DWORD,wintypes.BOOL,DWORD]
k32.OpenProcess.restype=wintypes.HANDLE
k32.GetProcessTimes.argtypes=[wintypes.HANDLE,ctypes.POINTER(wintypes.FILETIME),ctypes.POINTER(wintypes.FILETIME),ctypes.POINTER(wintypes.FILETIME),ctypes.POINTER(wintypes.FILETIME)]
for function in (ip.GetExtendedTcpTable,ip.GetExtendedUdpTable):
    function.argtypes=[ctypes.c_void_p,ctypes.POINTER(DWORD),wintypes.BOOL,DWORD,ctypes.c_int,DWORD]
    function.restype=DWORD


def endpoints():
    result=[]
    for protocol,function,kind in (('TCP',ip.GetExtendedTcpTable,5),('UDP',ip.GetExtendedUdpTable,1)):
        for family,row_type in ((socket.AF_INET,TCP4 if protocol=='TCP' else UDP4),(socket.AF_INET6,TCP6 if protocol=='TCP' else UDP6)):
            size=DWORD()
            error=function(None,ctypes.byref(size),False,family,kind,0)
            if error not in (0,122):raise OSError(error,'network table size')
            for _ in range(3):
                buffer=ctypes.create_string_buffer(max(size.value,4))
                error=function(buffer,ctypes.byref(size),False,family,kind,0)
                if error==122:continue
                if error:raise OSError(error,'network table read')
                count=DWORD.from_buffer_copy(buffer).value
                assert 4+count*ctypes.sizeof(row_type)<=len(buffer),'invalid network table length'
                for i in range(count):
                    row=row_type.from_buffer_copy(buffer,4+i*ctypes.sizeof(row_type))
                    def address(value):
                        data=int(value).to_bytes(4,'little') if family==socket.AF_INET else bytes(value)
                        return socket.inet_ntop(family,data)
                    result.append({'pid':int(row.pid),'protocol':protocol,'family':int(family),'local':address(row.local),'local_port':socket.ntohs(row.local_port & 65535),
                                   'remote':address(row.remote) if protocol=='TCP' else None,'remote_port':socket.ntohs(row.remote_port & 65535) if protocol=='TCP' else None,'state':int(row.state) if protocol=='TCP' else None})
                break
            else:raise RuntimeError('network table changed repeatedly')
    return result


def creation_time_from_handle(handle):
    """Read an existing handle without rediscovering or closing its process."""
    created,ended,kernel,user=(wintypes.FILETIME() for _ in range(4))
    if not k32.GetProcessTimes(handle,ctypes.byref(created),ctypes.byref(ended),ctypes.byref(kernel),ctypes.byref(user)):raise ctypes.WinError(ctypes.get_last_error())
    return (created.dwHighDateTime<<32)|created.dwLowDateTime


def creation_time(pid):
    handle=k32.OpenProcess(0x1000,False,pid)
    if not handle:
        error=ctypes.get_last_error()
        if error in (87,1168):return None  # Process exited between snapshots.
        raise OSError(error,'OpenProcess identity check')
    try:
        return creation_time_from_handle(handle)
    finally:k32.CloseHandle(handle)


def process_tree(root, root_created):
    # A later PID generation must never inherit this snapshot's name/parent.
    boundary=wintypes.FILETIME()
    k32.GetSystemTimeAsFileTime(ctypes.byref(boundary))
    snapshot_bound=(boundary.dwHighDateTime<<32)|boundary.dwLowDateTime
    handle=k32.CreateToolhelp32Snapshot(2,0)
    if handle in (None,ctypes.c_void_p(-1).value):raise ctypes.WinError()
    try:
        pe=PE32();pe.size=ctypes.sizeof(PE32);rows=[]
        ok=k32.Process32FirstW(handle,ctypes.byref(pe))
        if not ok:raise ctypes.WinError()
        while ok:
            rows.append((pe.pid,pe.parent,pe.name));ok=k32.Process32NextW(handle,ctypes.byref(pe))
        error=ctypes.get_last_error()
        if error!=18:raise OSError(error,'Process32NextW did not end normally')
    finally:k32.CloseHandle(handle)
    born=creation_time(root)
    if born is None or born!=root_created or born>snapshot_bound:return {}
    owned={root:{'created':born,'parent':None,'name':None}};changed=True
    while changed:
        previous=len(owned)
        for pid,parent,name in rows:
            if pid not in owned and parent in owned:
                child_born=creation_time(pid)
                # A stale parent PID may have been reused; a true child cannot predate its parent.
                if child_born is not None and owned[parent]['created']<=child_born<=snapshot_bound:
                    owned[pid]={'created':child_born,'parent':parent,'name':name}
        changed=len(owned)!=previous
    return {pid:data for pid,data in owned.items() if pid!=root}


def main():
    parser=argparse.ArgumentParser();parser.add_argument('label');parser.add_argument('--armed',action='store_true');args=parser.parse_args()
    if not args.armed or not args.label.replace('_','').isalnum():raise SystemExit('label and --armed required')
    root=Path(__file__).resolve().parent
    out=root/'out'/'network-sampling'/args.label;out.mkdir(parents=True,exist_ok=False)
    # Positive controls: table access must actually see owned IPv4 TCP and UDP endpoints.
    with socket.socket() as listener,socket.socket() as client,socket.socket(type=socket.SOCK_DGRAM) as udp:
        listener.bind(('127.0.0.1',0));listener.listen(1);client.connect(listener.getsockname());connection,_=listener.accept()
        with connection:
            udp.bind(('127.0.0.1',0));control=endpoints()
            assert any(r['pid']==os.getpid() and r['protocol']=='TCP' and r['remote_port']==listener.getsockname()[1] for r in control),'TCP positive control not observed'
            assert any(r['pid']==os.getpid() and r['protocol']=='UDP' and r['local_port']==udp.getsockname()[1] for r in control),'UDP positive control not observed'
    report={'method':'sampled GetExtendedTcpTable/GetExtendedUdpTable IPv4+IPv6, owned process tree only','limitations':['Not packet/ETW tracing; endpoints shorter than the actual sampling gap may be missed.','Does not attribute requests delegated to shared Windows services.','Covers only the SYNTH settings-consumer journey, not every product function.'],
            'positive_controls':{'tcp_ipv4':True,'udp_ipv4':True},'exe_sha256':hashlib.sha256((root.parent/'src-tauri/target/release/promptshot.exe').read_bytes()).hexdigest(),'owned_processes':{},'observed_endpoints':[],'samples':0,'max_sampling_gap_seconds':0}
    log=(out/'consumer-output.txt').open('x',encoding='utf-8')
    child=None;seen=set();last=None;start=time.monotonic()
    try:
        child=subprocess.Popen([sys.executable,str(root/'settings_consumers_harness.py'),args.label+'_CONSUMERS','--armed'],stdout=log,stderr=subprocess.STDOUT)
        # Popen retains the original Windows process handle even if its PID exits.
        root_created=creation_time_from_handle(getattr(child,'_handle'))
        while child.poll() is None:
            now=time.monotonic()
            if now-start>90:raise TimeoutError('owned consumer test exceeded its limit')
            if last is not None:report['max_sampling_gap_seconds']=max(report['max_sampling_gap_seconds'],now-last)
            last=now
            tree={pid:data for pid,data in process_tree(child.pid, root_created).items() if data['name'].lower() in ('promptshot.exe','msedgewebview2.exe')}
            report['owned_processes'].update({str(pid):data['name'] for pid,data in tree.items()})
            report.setdefault('process_identities',{}).update({str(pid):data for pid,data in tree.items()})
            for row in endpoints():
                if row['pid'] in tree and creation_time(row['pid'])==tree[row['pid']]['created']:
                    key=json.dumps(row,sort_keys=True)
                    if key not in seen:seen.add(key);report['observed_endpoints'].append(row)
            report['samples']+=1;time.sleep(.05)
        report['consumer_exit_code']=child.returncode
        report['duration_seconds']=time.monotonic()-start
        assert child.returncode==0,'consumer path failed; see captured output'
        assert 'promptshot.exe' in [name.lower() for name in report['owned_processes'].values()],'app never observed'
        assert 'msedgewebview2.exe' in [name.lower() for name in report['owned_processes'].values()],'WebView descendants never observed'
        report['external_tcp_observed']=any(r['remote'] not in (None,'0.0.0.0','::','127.0.0.1','::1') for r in report['observed_endpoints'])
        report['any_owned_endpoint_observed']=bool(report['observed_endpoints'])
    finally:
        if child is not None and child.poll() is None:subprocess.run(['taskkill','/F','/T','/PID',str(child.pid)],capture_output=True)
        log.close();(out/'report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps(report,ensure_ascii=False,indent=2))


if __name__=='__main__':main()
