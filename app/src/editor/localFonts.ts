import type {Annotation} from './model/types';
export const FONT_CHOICES=[{family:'Geist Variable',label:'Geist'},{family:'Geist Mono Variable',label:'Geist Mono'},...['Arial','Segoe UI','Verdana','Georgia','Times New Roman','Courier New'].map(family=>({family,label:family}))];
export interface LocalFont {family:string;label:string}
/** Session-only faces. The project preserves the SHA-derived family, NOT the font bytes. */
export class LocalFonts {
 private assets=new Map<string,{asset:LocalFont;face:FontFace;bytes:number}>();
 private pending=false;
 private disposed=false;
 constructor(private set:Pick<FontFaceSet,'add'|'delete'>=document.fonts,private factory:(family:string,bytes:ArrayBuffer)=>FontFace=(family,bytes)=>new FontFace(family,bytes)){}
 get choices(){return Array.from(this.assets.values(),a=>a.asset);}
 async import(file:File):Promise<LocalFont>{
  if(this.disposed||this.pending)throw Error('Import déjà en cours');
  if(!/\.(ttf|otf|woff2?)$/i.test(file.name)||file.size<4||file.size>8*1024*1024)throw Error('Police locale TTF, OTF, WOFF ou WOFF2 : 8 Mo maximum');
  if(this.assets.size>=8||Array.from(this.assets.values()).reduce((n,a)=>n+a.bytes,0)+file.size>32*1024*1024)throw Error('Polices limitées à 8 fichiers / 32 Mo par éditeur');
  this.pending=true;
  try{
   const bytes=await file.arrayBuffer();if(bytes.byteLength!==file.size)throw Error('Taille de police invalide');
   const a=new Uint8Array(bytes),tag=String.fromCharCode(...a.subarray(0,4));
   if(!(a[0]===0&&a[1]===1&&a[2]===0&&a[3]===0)&&!['OTTO','wOFF','wOF2'].includes(tag))throw Error('Format de police invalide');
   if(['wOFF','wOF2'].includes(tag)){
    if(bytes.byteLength<48)throw Error('En-tête de police compressée invalide');
    const expanded=new DataView(bytes).getUint32(16,false);
    if(expanded<12||expanded>16*1024*1024)throw Error('Police décompressée limitée à 16 Mo');
   }
   const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');
   const family=`PSLocal_${hash}`,old=this.assets.get(family);if(old)return old.asset;
   const face=await this.factory(family,bytes).load();
   if(this.disposed)throw Error('Éditeur fermé');
   const asset={family,label:file.name.replace(/\.[^.]+$/,'').replace(/[^\p{L}\p{N} _.-]/gu,'').trim().slice(0,64)||'Police locale'};
   this.set.add(face);this.assets.set(family,{asset,face,bytes:bytes.byteLength});return asset;
  }finally{this.pending=false;}
 }
 dispose(){this.disposed=true;for(const a of this.assets.values())this.set.delete(a.face);this.assets.clear();}
}
export function missingLocalFonts(annotations:readonly Annotation[],available:ReadonlySet<string>):string[]{return [...new Set(annotations.flatMap(a=>a.type==='text'&&a.style!=='mono'&&a.fontFamily.startsWith('PSLocal_')&&!available.has(a.fontFamily)?[a.fontFamily]:[]))];}
