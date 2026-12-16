import {backgroundGeometry,outputDimensions} from './model/background';
import type {Background} from './model/types';
/** Derived raster style, NOT an exact CSS box-shadow reproduction.
 * Black .65, offset (0,30), three separable radius-17 box passes.
 * Finite support 51; no spread/outline/corner change of source. Physical px. */
export function presentationGeometry(w:number,h:number,b?:Background,shadow=false){
 if(!shadow)return backgroundGeometry(w,h,b);
 outputDimensions(w,h);
 if(!b){outputDimensions(w+102,h+102);return {w:w+102,h:h+102,x:51,y:21};}
 // Symmetric reserved footprint keeps Auto Balance centering the CAPTURE,
 // not the downward-displaced shadow. Padding remains an additional minimum.
 const g=backgroundGeometry(w+102,h+162,b);return {...g,x:g.x+51,y:g.y+81};
}
/** Alpha-only filtering of the already confidential cropped raster. Zero outside.
 * Sliding sums are O(pixels), independent of radius; Float32 avoids per-pass rounding. */
export function shadowPixels(alpha:Uint8ClampedArray,w:number,h:number,ow:number,oh:number,x:number,y:number):Uint8ClampedArray {
 outputDimensions(w,h);outputDimensions(ow,oh);
 if(alpha.length!==w*h*4||![x,y].every(Number.isSafeInteger)||x<51||y<21||x+w+51>ow||y+h+81>oh)throw new Error('Bornes de l’ombre invalides');
 let a=new Float32Array(ow*oh),b=new Float32Array(ow*oh);
 for(let sy=0;sy<h;sy++)for(let sx=0;sx<w;sx++)a[(sy+y+30)*ow+sx+x]=alpha[(sy*w+sx)*4+3];
 const radius=17,size=35;
 for(let pass=0;pass<3;pass++)for(const horizontal of [true,false]){
  const lines=horizontal?oh:ow,n=horizontal?ow:oh,stride=horizontal?1:ow;
  for(let line=0;line<lines;line++){
   const start=horizontal?line*ow:line;let sum=0;
   for(let k=0;k<=radius&&k<n;k++)sum+=a[start+k*stride];
   for(let k=0;k<n;k++){
    b[start+k*stride]=sum/size;
    if(k-radius>=0)sum-=a[start+(k-radius)*stride];
    if(k+radius+1<n)sum+=a[start+(k+radius+1)*stride];
   }
  }
  [a,b]=[b,a];
 }
 const rgba=new Uint8ClampedArray(ow*oh*4);
 for(let i=0;i<a.length;i++)rgba[i*4+3]=Math.round(Math.max(0,a[i])*.65);
 return rgba;
}
