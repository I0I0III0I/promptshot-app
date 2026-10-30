"""Reusable SYNTH .pshot + independent PNG inspector. No desktop imports.
The .pshot deliberately contains confidential originals; NEVER share it as redacted output.
"""
import base64
import io
import json
import struct
import zlib
from pathlib import Path
from typing import Any


def inspect_png(data):
    from PIL import Image
    assert data[:8]==b'\x89PNG\r\n\x1a\n','PNG signature'
    pos=8
    kinds=[]
    while pos<len(data):
        assert pos+12<=len(data),'truncated chunk'
        size=struct.unpack('>I',data[pos:pos+4])[0]
        kind=data[pos+4:pos+8]
        end=pos+12+size
        assert end<=len(data),'truncated payload'
        assert zlib.crc32(data[pos+4:end-4])&0xffffffff==struct.unpack('>I',data[end-4:end])[0],'CRC'
        assert kind in (b'IHDR',b'IDAT',b'IEND'),f'noncanonical/private chunk {kind!r}'
        kinds.append(kind)
        pos=end
    assert kinds[0]==b'IHDR' and kinds[-1]==b'IEND' and kinds.count(b'IHDR')==1 and kinds.count(b'IEND')==1,'PNG framing'
    image=Image.open(io.BytesIO(data)).convert('RGBA')
    pixels=image.tobytes()
    assert all(pixels[i+3] or pixels[i:i+3]==b'\0\0\0' for i in range(0,len(pixels),4)),'hidden RGB under zero alpha'
    return image


def write_fixture(out:Path)->tuple[Path,dict[str,Any]]:
    """Normal editable project path, no capture or test-only export backdoor."""
    from PIL import Image
    out.mkdir(parents=True,exist_ok=True)
    source=Image.new('RGBA',(320,180))
    for y in range(180):
        for x in range(320):
            v=255 if x%2 else 0
            source.putpixel((x,y),(v,v,v,255))
    def encoded(image,fmt,**options):
        stream=io.BytesIO();image.save(stream,format=fmt,**options)
        return base64.b64encode(stream.getvalue()).decode('ascii')
    png=encoded(source,'PNG')
    jpeg=encoded(Image.new('RGB',(160,180),(230,60,30)),'JPEG',quality=100)
    webp=encoded(Image.new('RGB',(160,180),(60,130,200)),'WEBP',lossless=True)
    matrix=[1,0,0,1,0,0]
    def annotation(id,type,x,y,w,h,**fields):
        return dict(id=id,type=type,x=x,y=y,w=w,h=h,transform=matrix,color='#000000',thickness=2,opacity=1,**fields)
    text=annotation('SYNTH-text-before-mask','text',24,108,240,32,text='SYNTH CONFIDENTIEL',style='plain',fontSize=18,fontFamily='Geist',align='left')
    top=annotation('SYNTH-after-mask','rectFill',48,48,16,16)
    top['color']='#00FF00'
    doc=dict(image=dict(w=320,h=180,ref='capture:SYNTH-private-original',transform=matrix),w=640,h=180,crop=dict(x=8,y=8,w=624,h=164),
        sources=[dict(w=160,h=180,ref='data:image/jpeg;base64,'+jpeg,transform=[1,0,0,1,320,0]),dict(w=160,h=180,ref='data:image/webp;base64,'+webp,transform=[1,0,0,1,480,0])],
        annotations=[text,annotation('SYNTH-blur','blur',32,32,96,64,radius=12,mode='secure'),annotation('SYNTH-pixelate','pixelate',160,32,96,64,blockSize=8,seed=42),annotation('SYNTH-text-mask','blur',24,104,240,40,radius=12,mode='secure'),top])
    file=dict(format='pshot',version=1,image=dict(w=320,h=180,png=png),document=doc)
    path=out/'SYNTH sortie confidentielle.pshot'
    path.write_text(json.dumps(file,ensure_ascii=False),encoding='utf-8')
    # Coordinates AFTER crop. Flat checker ROI has an exact independent mean;
    # later green annotation must survive the earlier blur.
    oracle=dict(size=[624,164],samples=[dict(point=[32,32],rgba=[128,128,128,255]),dict(point=[48,48],rgba=[0,255,0,255]),dict(point=[500,42],rgba=[60,130,200,255])])
    (out/'oracle.json').write_text(json.dumps(oracle,indent=2),encoding='utf-8')
    return path,oracle


if __name__=='__main__':
    import argparse
    p=argparse.ArgumentParser();p.add_argument('--out',type=Path,required=True)
    args=p.parse_args();print(write_fixture(args.out)[0])
