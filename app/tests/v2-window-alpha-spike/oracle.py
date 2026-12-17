"""Independent byte oracle; no Win32 calls, no fixture-producer imports."""
from collections import Counter
import unittest

W,H=192,96
EXPECTED_BGRA=((24,80,200,255),(20,60,100,128),(50,25,10,64),(0,0,0,0))

def analyze(raw, sanitized, occluded=False):
    if len(raw)!=W*H*4 or len(sanitized)!=len(raw):
        return {'pass':False,'reason':'invalid extent'}
    alpha=Counter(raw[3::4]); mismatches=0; rgb_mismatches=0; alpha_mismatches=0; sanitize_mismatches=0
    transparent_nonzero=0
    samples=[]
    for y in range(H):
        for x in range(W):
            i=(y*W+x)*4; p=tuple(raw[i:i+4])
            expected=(40,100,160,255) if occluded and x<4 and y<4 else EXPECTED_BGRA[x//48]
            mismatches+=p!=expected
            rgb_mismatches+=p[:3]!=expected[:3]
            alpha_mismatches+=p[3]!=expected[3]
            q=(0,0,0,0) if p[3]==0 else (p[2],p[1],p[0],p[3])
            sanitize_mismatches+=tuple(sanitized[i:i+4])!=q
            transparent_nonzero+=p[3]==0 and any(p[:3])
            if y==48 and x in (24,72,120,168):samples.append({'xy':[x,y],'expected_bgra':expected,'actual_bgra':p})
    marker=tuple(raw[:4])==(40,100,160,255) if occluded else None
    return {'pass':mismatches==0 and sanitize_mismatches==0,'pixel_count':W*H,'pixel_mismatches':mismatches,'alpha_mismatches':alpha_mismatches,'rgb_mismatches':rgb_mismatches,'alpha_histogram':dict(sorted(alpha.items())),'raw_transparent_nonzero_rgb_pixels':transparent_nonzero,'sanitization_mismatches':sanitize_mismatches,'fresh_occluded_marker':marker,'samples':samples}

class OracleTests(unittest.TestCase):
    def test_accepts_known_premultiplied_frame(self):
        raw=b''.join(bytes(EXPECTED_BGRA[x//48]) for y in range(H) for x in range(W))
        rgba=b''.join(bytes((p[2],p[1],p[0],p[3])) for p in (raw[i:i+4] for i in range(0,len(raw),4)))
        self.assertTrue(analyze(raw,rgba)['pass'])
    def test_rejects_opaque_alpha(self):
        raw=b''.join(bytes((*EXPECTED_BGRA[x//48][:3],255)) for y in range(H) for x in range(W))
        self.assertFalse(analyze(raw,raw)['pass'])

if __name__=='__main__':unittest.main()
