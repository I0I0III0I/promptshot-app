function concat(parts:readonly Uint8Array[]):Uint8Array {
 const out=new Uint8Array(parts.reduce((n,p)=>n+p.length,0));let offset=0;
 for(const part of parts){out.set(part,offset);offset+=part.length;}return out;
}
export function chunk(type:string,data:Uint8Array):Uint8Array {
 const out=new Uint8Array(data.length+12),view=new DataView(out.buffer);view.setUint32(0,data.length);
 out.set(Array.from(type,c=>c.charCodeAt(0)),4);out.set(data,8);
 let crc=0xffffffff;for(const b of out.subarray(4,-4)){crc^=b;for(let k=0;k<8;k++)crc=(crc&1)?0xedb88320^(crc>>>1):crc>>>1;}
 view.setUint32(out.length-4,(crc^0xffffffff)>>>0);return out;
}
export const legalDepths:Record<number,number[]>={0:[1,2,4,8,16],2:[8,16],3:[1,2,4,8],4:[8,16],6:[8,16]};
/** Synthetic 1x1 PNGs, CRC always recomputed, no browser encoder repair. */
export function pngHeader(depth=8,color=6,compression=0,filter=0,interlace=0):string {
 const header=new Uint8Array(13),view=new DataView(header.buffer);view.setUint32(0,1);view.setUint32(4,1);header.set([depth,color,compression,filter,interlace],8);
 const channels=({0:1,2:3,3:1,4:2,6:4} as Record<number,number>)[color]??4;
 const row=new Uint8Array(1+Math.ceil(channels*depth/8));
 // One stored deflate block + Adler32; all samples and filter byte are zero.
 const size=row.length,zlib=concat([Uint8Array.of(0x78,0x01,1,size&255,size>>>8,(~size)&255,((~size)>>>8)&255),row,Uint8Array.of((size>>>8)&255,size&255,0,1)]);
 const parts=[Uint8Array.of(137,80,78,71,13,10,26,10),chunk('IHDR',header)];
 if(color===3)parts.push(chunk('PLTE',Uint8Array.of(0,0,0)));
 parts.push(chunk('IDAT',zlib),chunk('IEND',new Uint8Array()));
 return 'data:image/png;base64,'+btoa(Array.from(concat(parts),b=>String.fromCharCode(b)).join(''));
}
export function headerCases(){
 const cases:{name:string;ref:string;accepted:boolean}[]=[];
 for(const [color,depths] of Object.entries(legalDepths))for(const depth of depths)for(const interlace of [0,1])cases.push({name:`valid-color-${color}-depth-${depth}-interlace-${interlace}`,ref:pngHeader(depth,Number(color),0,0,interlace),accepted:true});
 for(const color of [0,2,3,4,6])for(const depth of [0,1,2,3,4,8,16,32,255])if(!legalDepths[color].includes(depth))cases.push({name:`invalid-depth-${depth}-color-${color}`,ref:pngHeader(depth,color),accepted:false});
 for(const color of [1,5,7,255])cases.push({name:`invalid-color-${color}`,ref:pngHeader(8,color),accepted:false});
 for(const value of [1,2,255]){
  cases.push({name:`invalid-compression-${value}`,ref:pngHeader(8,6,value),accepted:false});
  cases.push({name:`invalid-filter-${value}`,ref:pngHeader(8,6,0,value),accepted:false});
 }
 for(const value of [2,3,255])cases.push({name:`invalid-interlace-${value}`,ref:pngHeader(8,6,0,0,value),accepted:false});
 return cases;
}
