"""Read-only inventory: connected/available display paths, active layout and DPI.
No topology/scale writes. Historical unavailable targets do not count as connected.
"""
import ctypes
from ctypes import wintypes
import json
from pathlib import Path
import sys


def inventory():
    import capture_harness as H
    u32 = ctypes.windll.user32
    class Header(ctypes.Structure):
        _fields_ = [('type', ctypes.c_uint32), ('size', ctypes.c_uint32),
                    ('lo', ctypes.c_uint32), ('hi', ctypes.c_int32), ('id', ctypes.c_uint32)]
    class TargetName(ctypes.Structure):
        _fields_ = [('header', Header), ('flags', ctypes.c_uint32), ('technology', ctypes.c_uint32),
                    ('manufacturer', ctypes.c_uint16), ('product', ctypes.c_uint16),
                    ('connector', ctypes.c_uint32), ('friendly', wintypes.WCHAR * 64),
                    ('path', wintypes.WCHAR * 128)]
    # Sizes validated against the Windows DISPLAYCONFIG structures used by display.py.
    assert ctypes.sizeof(Header) == 20 and ctypes.sizeof(TargetName) == 420
    targets = {}
    for _ in range(3):
        count, modes_count = ctypes.c_uint32(), ctypes.c_uint32()
        result = u32.GetDisplayConfigBufferSizes(1, ctypes.byref(count), ctypes.byref(modes_count))
        if result: raise OSError(result, 'GetDisplayConfigBufferSizes')
        paths = (ctypes.c_byte * (72 * count.value))()
        modes = (ctypes.c_byte * (64 * modes_count.value))()
        result = u32.QueryDisplayConfig(1, ctypes.byref(count), paths, ctypes.byref(modes_count), modes, None)
        if result == 122: continue
        if result: raise OSError(result, 'QueryDisplayConfig')
        for i in range(count.value):
            offset = i * 72
            lo = ctypes.c_uint32.from_buffer(paths, offset + 20).value
            hi = ctypes.c_int32.from_buffer(paths, offset + 24).value
            target_id = ctypes.c_uint32.from_buffer(paths, offset + 28).value
            available = bool(ctypes.c_int32.from_buffer(paths, offset + 60).value)
            active = bool(ctypes.c_uint32.from_buffer(paths, offset + 68).value & 1)
            key = (lo, hi, target_id)
            if key not in targets:
                name = TargetName(); name.header = Header(2, ctypes.sizeof(TargetName), lo, hi, target_id)
                error = u32.DisplayConfigGetDeviceInfo(ctypes.byref(name))
                targets[key] = {'target': target_id, 'name': name.friendly if error == 0 else None,
                                'name_query_error': error, 'available': False, 'active': False}
            targets[key]['available'] |= available
            targets[key]['active'] |= active
        break
    else: raise RuntimeError('Display topology changed repeatedly while reading')
    return {'read_only': True, 'active_monitors': H.monitors(), 'targets': list(targets.values()),
            'available_target_count': sum(t['available'] for t in targets.values())}


if __name__ == '__main__':
    data = inventory()
    text = json.dumps(data, ensure_ascii=False, indent=2)
    if len(sys.argv) > 1:
        path = Path(sys.argv[1]); path.parent.mkdir(parents=True, exist_ok=True)
        with path.open('x', encoding='utf-8') as output: output.write(text)
    print(text)
