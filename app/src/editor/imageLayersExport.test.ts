import {expect,it} from 'vitest';
import {createCanvas,loadImage} from '@napi-rs/canvas';
import {appendImages,createDocument} from './model/ops';
import {placeImage} from './imageLayers';
import {parse,serialize} from './model/pshot';
import {exportRaster} from './exportRaster';
import {IDENTITY} from './model/types';
it('exports transformed independent originals, ordered privacy/annotations, crop and margins after private project roundtrip',async()=>{
 const original=createCanvas(8,8);original.getContext('2d').fillStyle='#ff0000';original.getContext('2d').fillRect(0,0,8,8);
 const extra=createCanvas(2,2);extra.getContext('2d').fillStyle='#0000ff';extra.getContext('2d').fillRect(0,0,2,2);
 const ref=extra.toDataURL('image/png');
 const moved=placeImage(appendImages(createDocument({w:8,h:8,ref:'capture:1'}),[{w:2,h:2,ref}]),1,[2,0,0,2,2,2]);
 const document={...moved,crop:{x:1,y:1,w:6,h:6},background:{version:1 as const,padding:2,ratio:'auto' as const,alignment:'center' as const,fill:{type:'solid' as const,color:'#123456' as const}},annotations:[{id:'mask',type:'pixelate' as const,x:2,y:2,w:4,h:4,blockSize:2,seed:1,transform:IDENTITY,color:'#000000' as const,thickness:1,opacity:1},{id:'top',type:'rectFill' as const,x:3,y:3,w:2,h:2,transform:IDENTITY,color:'#00ff00' as const,thickness:1,opacity:1,shadow:false}]};
 const f={format:'pshot' as const,version:1 as const,image:{w:8,h:8,png:original.toDataURL('image/png').split(',')[1]},document};
 const reopened=parse(serialize(f));expect(reopened.document).toEqual(document);expect(reopened.image).toEqual(f.image);
 const source=await loadImage(`data:image/png;base64,${reopened.image.png}`),second=await loadImage(reopened.document.sources![0].ref);
 const raster=exportRaster(reopened.document,source as unknown as CanvasImageSource,{light:'#ffffff',dark:'#000000'},()=>second as unknown as CanvasImageSource,(w,h)=>createCanvas(w,h) as unknown as HTMLCanvasElement);
 expect([raster.w,raster.h]).toEqual([10,10]);
 for(let y=0;y<10;y++)for(let x=0;x<10;x++){
 const color=x<2||y<2||x>=8||y>=8?[18,52,86,255]:x>=4&&x<6&&y>=4&&y<6?[0,255,0,255]:x>=3&&x<7&&y>=3&&y<7?[0,0,255,255]:[255,0,0,255];
 expect(Array.from(raster.rgba.slice((y*10+x)*4,(y*10+x+1)*4)),`${x},${y}`).toEqual(color);
 }
});
