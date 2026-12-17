"""Create explicit SYNTH raster fixtures; no OS queries or capture APIs.
PNG uses independent stdlib encoder, retaining hidden RGB to test sanitization.
Run deliberately to refresh permanent fixtures (not during tests).
"""
from pathlib import Path
import struct
import zlib

ROOT = Path(__file__).resolve().parent / 'fixtures'
ROOT.mkdir(exist_ok=True)

def png(name, width, height, pixels):
    assert len(pixels) == width * height * 4
    def chunk(kind, data):
        return struct.pack('>I', len(data)) + kind + data + struct.pack('>I', zlib.crc32(kind + data))
    scan = b''.join(b'\0' + bytes(pixels[y*width*4:(y+1)*width*4]) for y in range(height))
    data = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', width, height, 8, 6, 0, 0, 0))
    data += chunk(b'IDAT', zlib.compress(scan)) + chunk(b'IEND', b'')
    (ROOT / name).write_bytes(data)

# Same green in opaque content and corners: chroma stripping would destroy it.
# Low and partial alpha retain independent source RGB, not composited desktop RGB.
window = [
    0,255,0,0, 255,0,255,128, 0,255,0,255, 23,67,91,0,
    0,255,0,255, 7,29,251,255, 120,90,60,127, 250,80,3,254,
    99,13,201,0, 40,80,120,1, 255,255,255,255, 0,0,0,0,
]
png('window-straight.png', 4, 3, window)
# Explicit synthetic independent shadow, not a claimed native OS shadow/kernel.
shadow = [c for y in range(5) for x in range(6) for c in (0,0,0, 64 if x in (0,5) or y in (0,4) else 128)]
png('shadow-layer.png', 6, 5, shadow)
