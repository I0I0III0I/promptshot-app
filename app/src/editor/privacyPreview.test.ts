import { describe, expect, it } from 'vitest';
import { redactPreview } from './privacyPreview';
import { blur, type RasterImage } from './raster';
import { IDENTITY, type BlurAnnotation } from './model/types';
import { randomPixelate } from './raster/randomPixelate';

function source(): RasterImage {
  return { width: 80, height: 60, data: Uint8ClampedArray.from({length:80*60*4}, (_,i)=>i%4===3?255:(i*71)%256) };
}
const mark:BlurAnnotation={id:'b',type:'blur',color:'#FF4B3E',thickness:4,opacity:1,transform:IDENTITY,x:10,y:12,w:24,h:20,radius:16,mode:'secure'};
describe('document-coordinate destructive privacy preview',()=>{
  it('routes seeded pixelation through random blocks, including translation',()=>{
    const s=source();
    const pixel={...mark,type:'pixelate' as const,blockSize:8,seed:123,transform:[1,0,0,1,4,3] as const};
    expect(redactPreview(s,[pixel])).toEqual(randomPixelate(s,{x:14,y:15,width:24,height:20},8,123));
    expect(redactPreview(s,[pixel]).data).not.toEqual(s.data);
  });
  it('uses the existing lossy blur and preserves its source buffer',()=>{
    const s=source(),snapshot=s.data.slice();
    const out=redactPreview(s,[mark]);
    expect(out).toEqual(blur(s,{x:10,y:12,width:24,height:20},16));
    expect(s.data).toEqual(snapshot);
    expect(out.data).not.toEqual(s.data);
  });
  it('moves the redaction with its annotation transform',()=>{
    const s=source();
    expect(redactPreview(s,[{...mark,transform:[1,0,0,1,8,-4]}])).toEqual(blur(s,{x:18,y:8,width:24,height:20},16));
  });
  it('conservatively covers the transformed rectangle and clips outside the image',()=>{
    const s=source();
    expect(redactPreview(s,[{...mark,transform:[2,0,0,1,-30,0]}])).toEqual(blur(s,{x:-10,y:12,width:48,height:20},16));
  });
  it('leaves source unchanged when no privacy annotation exists',()=>{
    const s=source();expect(redactPreview(s,[])).toBe(s);
  });
});
