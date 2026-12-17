"""Offline independent PNG/.pshot oracle. Only private SYNTH artifacts are read."""
import argparse,base64,binascii,json,struct,zlib
from pathlib import Path

def decode(data):
    assert data[:8]==b'\x89PNG\r\n\x1a\n'
    offset=8;chunks=[];compressed=b'';w=h=None
    while offset<len(data):
        size=struct.unpack('>I',data[offset:offset+4])[0];kind=data[offset+4:offset+8]
        body=data[offset+8:offset+8+size];end=offset+8+size
        assert len(body)==size and binascii.crc32(kind+body)&0xffffffff==struct.unpack('>I',data[end:end+4])[0]
        chunks.append(kind.decode())
        if kind==b'IHDR':
            w,h,depth,color,compression,filtering,interlace=struct.unpack('>IIBBBBB',body)
            assert (depth,color,compression,filtering,interlace)==(8,6,0,0,0)
        if kind==b'IDAT':compressed+=body
        offset=end+4
        if kind==b'IEND':break
    assert offset==len(data) and chunks[0]=='IHDR' and chunks[-1]=='IEND'
    assert set(chunks)<= {'IHDR','IDAT','IEND'}
    assert w is not None and h is not None
    raw=zlib.decompress(compressed);stride=w*4;assert len(raw)==h*(stride+1)
    result=bytearray();previous=[0]*stride
    for y in range(h):
        f=raw[y*(stride+1)];row=list(raw[y*(stride+1)+1:(y+1)*(stride+1)])
        assert 0<=f<=4
        for i in range(stride):
            left=row[i-4] if i>=4 else 0;up=previous[i];ul=previous[i-4] if i>=4 else 0
            p=left+up-ul;dist=[abs(p-left),abs(p-up),abs(p-ul)]
            paeth=[left,up,ul][dist.index(min(dist))]
            prediction=[0,left,up,(left+up)//2,paeth][f]
            row[i]=(row[i]+prediction)&255
        result.extend(row);previous=row
    return w,h,bytes(result),chunks

def verify(out):
    expected=bytes([0,0,0,0,199,120,40,128,40,100,199,64,200,80,24,255])
    observations={}
    for name in ['original.png','thumbnail.png']:
        w,h,rgba,chunks=decode((out/name).read_bytes());assert (w,h)==(4,1);assert rgba==expected
        observations[name]={'dimensions':[w,h],'rgba':list(rgba),'chunks':chunks}
    project=json.loads((out/'synthetic.pshot').read_text())
    encoded=base64.b64decode(project['image']['png'],validate=True)
    assert encoded==(out/'original.png').read_bytes();assert decode(encoded)[2]==expected
    observations['pshotOriginalIdentical']=True
    (out/'independent-oracle.json').write_text(json.dumps(observations,indent=2))
    print('PASS independent PNG decompression/CRC + exact RGBA + .pshot original bytes')
if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('private_output',type=Path)
    verify(parser.parse_args().private_output)
