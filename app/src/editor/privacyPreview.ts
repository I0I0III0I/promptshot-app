import type { Annotation } from './model/types';
import { blur, softBlur, type RasterImage, type Rect } from './raster';
import { randomPixelate } from './raster/randomPixelate';

/** Bounding rectangle shared by destructive rasterization and the preview clip. */
export function privacyRect(annotation: Annotation): Rect | null {
  if(annotation.type!=='blur'&&annotation.type!=='pixelate')return null;
  const {x,y,w,h,transform:[a,b,c,d,tx,ty]}=annotation;
  const points=[[x,y],[x+w,y],[x,y+h],[x+w,y+h]].map(([px,py])=>[a*px+c*py+tx,b*px+d*py+ty]);
  const left=Math.floor(Math.min(...points.map(p=>p[0]))),top=Math.floor(Math.min(...points.map(p=>p[1])));
  const right=Math.ceil(Math.max(...points.map(p=>p[0]))),bottom=Math.ceil(Math.max(...points.map(p=>p[1])));
  return {x:left,y:top,width:right-left,height:bottom-top};
}

/** Input pixels are already in document coordinates. Never mutates the source.
 * Non-axis-aligned legacy transforms conservatively redact their bounding box.
 * Both blur modes fully redact the rectangle; 'soft' additionally feathers its edge
 * outwards (raster softBlur), 'secure' keeps a hard edge.
 * Project originals stay editable; image exports must flatten these pixels.
 */
export function redactPreview(source: RasterImage, annotations: readonly Annotation[]): RasterImage {
  let result=source;
  for(const annotation of annotations){
    if(annotation.type!=='blur'&&annotation.type!=='pixelate')continue;
    const rect=privacyRect(annotation)!;
    result=annotation.type==='pixelate'?randomPixelate(result,rect,annotation.blockSize,annotation.seed)
      :annotation.mode==='soft'?softBlur(result,rect,annotation.radius):blur(result,rect,annotation.radius);
  }
  return result;
}
