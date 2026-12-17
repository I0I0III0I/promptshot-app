/** Personal backgrounds accept static embedded PNG only, never paths/URLs.
 * Original bytes remain private project assets; output always freshly flattened.
 * Framing/CRC/IHDR semantics checked before a resolver or Canvas allocation.
 * This is bounded structural admission, not IDAT decompression. */
export function validateBackgroundPng(ref:unknown,w:unknown,h:unknown):void {
 const fail=():never=>{throw new Error('Invalid background PNG (local, static, 16 MiB / 16 Mpx maximum)');};
 if(typeof ref!=='string'||ref.length>24*1024*1024||!Number.isSafeInteger(w)||!Number.isSafeInteger(h)||(w as number)<=0||(h as number)<=0||(w as number)>16384||(h as number)>16384||(w as number)*(h as number)>16777216)fail();
 const match=/^data:image\/png;base64,([A-Za-z0-9+/]*={0,2})$/.exec(ref as string);if(!match||!match[1]||match[1].length%4)fail();
 const encoded=match![1],padding=encoded.endsWith('==')?2:encoded.endsWith('=')?1:0;
 if(encoded.length/4*3-padding>16*1024*1024)fail();
 const raw=atob(encoded);if(raw.length>16*1024*1024||btoa(raw)!==match![1]||raw.slice(0,8)!=='\x89PNG\r\n\x1a\n')fail();
 const bytes=Uint8Array.from(raw,c=>c.charCodeAt(0)),view=new DataView(bytes.buffer);
 let offset=8,header=false,data=false,ended=false;
 while(offset+12<=bytes.length){
  const length=view.getUint32(offset),type=raw.slice(offset+4,offset+8),end=offset+8+length;
  if(end+4>bytes.length||!/^[A-Za-z]{4}$/.test(type)||type==='acTL')fail();
  let crc=0xffffffff;for(let i=offset+4;i<end;i++){crc^=bytes[i];for(let k=0;k<8;k++)crc=(crc&1)?0xedb88320^(crc>>>1):crc>>>1;}
  if(((crc^0xffffffff)>>>0)!==view.getUint32(end))fail();
  if(!header){
   if(type!=='IHDR'||length!==13||view.getUint32(offset+8)!==w||view.getUint32(offset+12)!==h)fail();
   // PNG IHDR: legal bit-depth/color pairs, deflate, adaptive filtering,
   // and either no interlace or Adam7. CRC alone does not validate semantics.
   const depth=bytes[offset+16],color=bytes[offset+17];
   const depths:Readonly<Record<number,readonly number[]>>={0:[1,2,4,8,16],2:[8,16],3:[1,2,4,8],4:[8,16],6:[8,16]};
   if(!depths[color]?.includes(depth)||bytes[offset+18]!==0||bytes[offset+19]!==0||bytes[offset+20]>1)fail();
   header=true;
  }
  else if(type==='IHDR')fail();
  if(type==='IDAT')data=true;
  offset=end+4;
  if(type==='IEND'){if(length!==0||offset!==bytes.length)fail();ended=true;break;}
 }
 if(!header||!data||!ended)fail();
}
