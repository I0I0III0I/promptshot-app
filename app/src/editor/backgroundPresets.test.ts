import {expect,it} from 'vitest';
import {createCanvas} from '@napi-rs/canvas';
import {createDocument} from './model/ops';
import {parse,serialize,type PshotFile} from './model/pshot';
import {exportRaster} from './exportRaster';
const ids=['tide','signal','ember','dawn','lagoon','iris','flare','mint','graphite','paper','noir','nuit-bleue','nuit-rose','braise','glacier','aube','citron','ocean','prisme','halo'];
const factory=(w:number,h:number)=>createCanvas(w,h) as unknown as HTMLCanvasElement;
function output(id:string,w=200,h=100){
 const source=createCanvas(w,h);const f={format:'pshot',version:1,image:{w,h,png:source.toDataURL('image/png').split(',')[1]},document:{...createDocument({w,h,ref:'SYNTH'}),background:{version:1,padding:0,ratio:'auto',alignment:'center',fill:{type:'preset',id}}}} as unknown as PshotFile;
 const d=parse(serialize(f)).document;
 return exportRaster(d,source as unknown as CanvasImageSource,{light:'#fff',dark:'#000'},()=>undefined,factory);
}
const pixel=(r:ReturnType<typeof output>,x:number,y:number)=>Array.from(r.rgba.slice((y*r.w+x)*4,(y*r.w+x)*4+4));
it.each(ids)('persists and renders stable reference preset %s',id=>{const r=output(id);expect(r.w).toBe(200);for(let i=3;i<r.rgba.length;i+=4)expect(r.rgba[i]).toBe(255);});
it('matches CSS 135 degree magic-corner linear gradient on non-square canvas',()=>{
 const r=output('tide');const c=createCanvas(r.w,r.h),ctx=c.getContext('2d');
 // CSS gradient line length = (width + height) / sqrt(2), not corner-to-corner.
 const g=ctx.createLinearGradient(25,-25,175,125);g.addColorStop(0,'#3D7BFF');g.addColorStop(1,'#8B6CFF');ctx.fillStyle=g;ctx.fillRect(0,0,r.w,r.h);
 const expected=ctx.getImageData(0,0,r.w,r.h).data;
 // Gradients are dithered (A15): ±1 LSB of TPDF noise on top of interpolation rounding.
 for(let i=0;i<r.rgba.length;i++)expect(Math.abs(r.rgba[i]-expected[i])).toBeLessThanOrEqual(2);
});
it('renders the elliptical 120% 90% radial fade over #0C0C0F, not a circular gradient',()=>{
 const r=output('signal',200,100);
 const sample=(x:number,y:number)=>{const t=Math.min(1,Math.hypot((x+.5-30)/240,(y+.5)/90)/.6);return [200,255,77].map((v,i)=>Math.round(v*(1-t)+[12,12,15][i]*t)).concat(255);};
 for(const [x,y] of [[30,0],[100,20],[0,50],[199,99]])pixel(r,x,y).forEach((v,i)=>expect(Math.abs(v-sample(x,y)[i])).toBeLessThanOrEqual(1));
 expect(pixel(r,199,99)).toEqual([12,12,15,255]);
});
it('preserves the three Prisme stops and Noir solid',()=>{
 expect(pixel(output('prisme',101,101),50,50)).toEqual([139,108,255,255]);
 expect(pixel(output('noir'),0,0)).toEqual([5,5,6,255]);
});
