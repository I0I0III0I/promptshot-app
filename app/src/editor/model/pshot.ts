import {validateBackground,validatePresentationShadowStyle} from './background';
import {presentationGeometry} from '../presentationShadow';
import { ARROW_STYLES, TEXT_STYLES, RECT_RADIUS_MAX, type EditorDocument } from './types';

export interface PshotFile {
  readonly format: 'pshot';
  readonly version: 1;
  /** Original, untransformed PNG, raw base64 (no data URL prefix). */
  readonly image: { readonly w: number; readonly h: number; readonly png: string };
  readonly document: EditorDocument;
}
type RecordValue = Record<string, unknown>;
function fail(path: string, message = 'invalid value'): never { throw new Error(`Invalid .pshot at ${path}: ${message}`); }
function object(v: unknown, path: string): RecordValue {
  if (v === null || typeof v !== 'object' || Array.isArray(v) || Object.getPrototypeOf(v) !== Object.prototype) fail(path, 'expected plain object');
  return v as RecordValue;
}
function keys(v: RecordValue, expected: string[], path: string): void {
  if (Object.keys(v).length !== expected.length || expected.some(k => !Object.hasOwn(v, k))) fail(path, 'unexpected or missing fields');
}
function number(v: unknown, path: string, min = -Infinity, max = Infinity): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) fail(path, 'expected finite number in range');
  return v;
}
function positive(v: unknown, path: string): number {
  const n = number(v, path); if (n <= 0) fail(path, 'expected positive number'); return n;
}
function integer(v: unknown, path: string, min = 1): number {
  const n = number(v, path, min); if (!Number.isSafeInteger(n)) fail(path, 'expected safe integer'); return n;
}
function string(v: unknown, path: string, nonempty = true): string {
  if (typeof v !== 'string' || (nonempty && !v.length)) fail(path, 'expected string');
  if(path!=='image.png'&&!path.endsWith('.ref')&&v.length>1000000)fail(path,'text limit: 1000000 maximum');return v;
}
function choice(v: unknown, options: readonly unknown[], path: string): void {
  if (!options.includes(v)) fail(path, 'unknown option');
}
function layerName(v: RecordValue, path: string): string[] {
  if (!Object.hasOwn(v, 'name')) return [];
  const name = string(v.name, `${path}.name`);
  if (!name.trim() || name.length > 128 || /[\u0000-\u001f\u007f]/.test(name)) fail(`${path}.name`, 'expected single-line name, 1–128 characters');
  return ['name'];
}
function layerFlags(v: RecordValue, path: string): string[] {
  return (['hidden', 'locked'] as const).filter(key => Object.hasOwn(v, key)).map(key => {
    if (typeof v[key] !== 'boolean') fail(`${path}.${key}`, 'expected boolean');
    return key;
  });
}
function matrix(v: unknown, path: string): void {
  if (!Array.isArray(v) || v.length !== 6) fail(path, 'expected affine matrix');
  Array.from(v).forEach((n, i) => number(n, `${path}[${i}]`));
  const determinant = v[0]*v[3] - v[1]*v[2];
  if (!Number.isFinite(determinant) || determinant === 0) fail(path, 'singular matrix');
}
function point(v: unknown, path: string): void {
  const p = object(v, path); keys(p, ['x', 'y'], path);
  number(p.x, `${path}.x`); number(p.y, `${path}.y`);
}
function rect(v: RecordValue, path: string): void {
  number(v.x, `${path}.x`); number(v.y, `${path}.y`);
  positive(v.w, `${path}.w`); positive(v.h, `${path}.h`);
}
function annotation(v: unknown, path: string): RecordValue {
  const a = object(v, path);
  string(a.id, `${path}.id`); matrix(a.transform, `${path}.transform`);
  if (!/^#(?:[\da-f]{3}|[\da-f]{4}|[\da-f]{6}|[\da-f]{8})$/i.test(string(a.color, `${path}.color`))) fail(`${path}.color`, 'expected hex color');
  positive(a.thickness, `${path}.thickness`); number(a.opacity, `${path}.opacity`, 0, 1);
  const base = ['id', 'type', 'transform', 'color', 'thickness', 'opacity', ...layerName(a, path), ...layerFlags(a, path)];
  if (Object.hasOwn(a, 'shadow')) { if (typeof a.shadow !== 'boolean') fail(`${path}.shadow`, 'expected boolean'); base.push('shadow'); }
  let fields: string[];
  switch (a.type) {
    case 'rect': case 'rectFill': case 'ellipse': case 'spotlight': case 'blur': case 'pixelate': case 'text': {
      rect(a, path); fields = ['x', 'y', 'w', 'h'];
      if ((a.type === 'rect' || a.type === 'rectFill') && Object.hasOwn(a, 'radius')) {
        fields.push('radius'); number(a.radius, `${path}.radius`, 0, RECT_RADIUS_MAX);
      }
      if (a.type === 'spotlight') { fields.push('dimOpacity'); number(a.dimOpacity, `${path}.dimOpacity`, 0, 1); }
      if (a.type === 'blur') { fields.push('radius', 'mode'); integer(a.radius, `${path}.radius`); choice(a.mode, ['secure', 'soft'], `${path}.mode`); }
      if (a.type === 'pixelate') { fields.push('blockSize', 'seed'); integer(a.blockSize, `${path}.blockSize`, 2); integer(a.seed, `${path}.seed`, 0); }
      if (a.type === 'text') {
        fields.push('text', 'style', 'fontSize', 'fontFamily', 'align');
        string(a.text, `${path}.text`, false); choice(a.style, TEXT_STYLES, `${path}.style`);
        positive(a.fontSize, `${path}.fontSize`); string(a.fontFamily, `${path}.fontFamily`); choice(a.align, ['left', 'center', 'right'], `${path}.align`);
      }
      break;
    }
    case 'line': case 'arrow':
      fields = ['start', 'end']; point(a.start, `${path}.start`); point(a.end, `${path}.end`);
      if (a.type === 'line' && Object.hasOwn(a, 'control')) { fields.push('control'); point(a.control, `${path}.control`); }
      if (a.type === 'arrow') { fields.push('style', 'control'); choice(a.style, ARROW_STYLES, `${path}.style`); point(a.control, `${path}.control`);
        if (Object.hasOwn(a, 'curved')) { fields.push('curved'); if (typeof a.curved !== 'boolean') fail(`${path}.curved`); }
      }
      break;
    case 'pencil': case 'highlighter':
      fields = ['points'];
      if (!Array.isArray(a.points) || !a.points.length) fail(`${path}.points`, 'expected nonempty points');
      Array.from(a.points).forEach((p, i) => point(p, `${path}.points[${i}]`));
      if (a.type === 'pencil') { fields.push('smoothing'); number(a.smoothing, `${path}.smoothing`, 0, 1); }
      else { fields.push('autoSize'); if (typeof a.autoSize !== 'boolean') fail(`${path}.autoSize`); }
      break;
    case 'counter':
      fields = ['x', 'y', 'radius', 'number']; number(a.x, `${path}.x`); number(a.y, `${path}.y`); positive(a.radius, `${path}.radius`); integer(a.number, `${path}.number`);
      break;
    default: fail(`${path}.type`, 'unknown annotation type');
  }
  keys(a, [...base, ...fields], path); return a;
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = (n & 1) ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
/** Validates canonical base64, PNG framing/chunk CRCs and IHDR dimensions.
 * Raster decompression/rendering is deliberately left to the image decoder.
 */
function png(v: unknown, w: number, h: number): void {
  const encoded = string(v, 'image.png');
  if (encoded.length>MAX_JSON || encoded.length%4!==0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(encoded)) fail('image.png', 'invalid or oversized base64');
  const raw = atob(encoded);
  if (btoa(raw) !== encoded || raw.slice(0, 8) !== '\x89PNG\r\n\x1a\n') fail('image.png', 'not a PNG');
  const bytes = Uint8Array.from(raw, c => c.charCodeAt(0));
  const view = new DataView(bytes.buffer);
  let offset = 8, header = false, data = false, ended = false;
  while (offset + 12 <= bytes.length) {
    const length = view.getUint32(offset), type = raw.slice(offset + 4, offset + 8), end = offset + 8 + length;
    if (end + 4 > bytes.length || !/^[A-Za-z]{4}$/.test(type)) fail('image.png', 'invalid PNG chunk');
    let crc = 0xffffffff;
    for (let i = offset + 4; i < end; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 255] ^ (crc >>> 8);
    if (((crc ^ 0xffffffff) >>> 0) !== view.getUint32(end)) fail('image.png', 'PNG checksum mismatch');
    if (!header) {
      if (type !== 'IHDR' || length !== 13 || view.getUint32(offset + 8) !== w || view.getUint32(offset + 12) !== h) fail('image.png', 'PNG dimensions/header mismatch');
      header = true;
    } else if (type === 'IHDR') fail('image.png', 'duplicate PNG header');
    if (type === 'IDAT') data = true;
    offset = end + 4;
    if (type === 'IEND') { if (length !== 0 || offset !== bytes.length) fail('image.png', 'invalid PNG end'); ended = true; break; }
  }
  if (!header || !data || !ended) fail('image.png', 'incomplete PNG');
}
function validate(value: unknown): asserts value is PshotFile {
  const f = object(value, 'root');
  if (f.format !== 'pshot') fail('format', 'expected pshot');
  if (f.version !== 1) {
    if (typeof f.version === 'number' && f.version > 1) fail('version', `version ${f.version} future non prise en charge`);
    fail('version', `unsupported version ${String(f.version)}`);
  }
  keys(f, ['format', 'version', 'image', 'document'], 'root');
  const image = object(f.image, 'image'); keys(image, ['w', 'h', 'png'], 'image');
  const w = integer(image.w, 'image.w'), h = integer(image.h, 'image.h');
  dimensions(w,h);
  png(image.png, w, h);
  const d = object(f.document, 'document'); keys(d, ['image', 'w', 'h', 'crop', 'annotations', ...(Object.hasOwn(d,'workspace')?['workspace']:[]), ...(Object.hasOwn(d,'sources')?['sources']:[]), ...(Object.hasOwn(d,'background')?['background']:[]),...(Object.hasOwn(d,'presentationShadow')?['presentationShadow']:[]),...(Object.hasOwn(d,'presentationShadowStyle')?['presentationShadowStyle']:[])], 'document');
  if(Object.hasOwn(d,'presentationShadowStyle')){try{validatePresentationShadowStyle(d.presentationShadowStyle);}catch{fail('document.presentationShadowStyle');}}
  if(Object.hasOwn(d,'workspace')){
    const ws=object(d.workspace,'document.workspace');keys(ws,['version','imageOrder'],'document.workspace');
    if(ws.version!==1)fail('document.workspace.version');
    const count=1+(Array.isArray(d.sources)?d.sources.length:0),order=ws.imageOrder;
    if(!Array.isArray(order)||order.length!==count||new Set(order).size!==count||order.some(i=>!Number.isInteger(i)||i<0||i>=count))fail('document.workspace.imageOrder');
  }
  if(Object.hasOwn(d,'presentationShadow')&&typeof d.presentationShadow!=='boolean')fail('document.presentationShadow');
  if(Object.hasOwn(d,'background'))validateBackground(d.background);
  let totalPixels=w*h;
  const backgroundFill=(d.background as EditorDocument['background'])?.fill;
  if(backgroundFill?.type==='image')totalPixels+=backgroundFill.w*backgroundFill.h;
  if(Object.hasOwn(d,'sources')){
    if(!Array.isArray(d.sources)||d.sources.length>256)fail('document.sources');
    Array.from(d.sources).forEach((v,i)=>{
      const path=`document.sources[${i}]`,s=object(v,path);keys(s,['w','h','ref','transform',...layerName(s,path)],path);
      const sw=integer(s.w,`${path}.w`),sh=integer(s.h,`${path}.h`);matrix(s.transform,`${path}.transform`);
      dimensions(sw,sh);totalPixels+=sw*sh;if(totalPixels>134217728)fail(path,'sources limit: 128 Mpx maximum');
      const ref=string(s.ref,`${path}.ref`);
      const match=/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]*={0,2})$/.exec(ref);
      if(!match||!match[2]||ref.length>48*1024*1024)fail(`${path}.ref`,'expected bounded embedded raster');
      if(match[1]==='png')png(match[2],sw,sh);
      else {
        const raw=atob(match[2]);if(btoa(raw)!==match[2])fail(`${path}.ref`);
        if(match[1]==='jpeg'?!raw.startsWith('\xff\xd8\xff'):!(raw.startsWith('RIFF')&&raw.slice(8,12)==='WEBP'))fail(`${path}.ref`);
      }
    });
  }
  const dw = integer(d.w, 'document.w'), dh = integer(d.h, 'document.h');
  for (const [bw,bh] of [[w,h],[dw,dh]]) if (bw>16384 || bh>16384 || bw*bh>67108864) fail('dimensions','16384 px / 64 Mpx maximum');
  const source = object(d.image, 'document.image'); keys(source, ['w', 'h', 'ref', 'transform', ...layerName(source, 'document.image')], 'document.image');
  if (source.w !== w || source.h !== h) fail('document.image', 'source dimensions mismatch');
  string(source.ref, 'document.image.ref'); matrix(source.transform, 'document.image.transform');
  if (d.crop !== null) {
    const c = object(d.crop, 'document.crop'); keys(c, ['x', 'y', 'w', 'h'], 'document.crop'); rect(c, 'document.crop');
    if (!d.workspace && ((c.x as number) < 0 || (c.y as number) < 0 || (c.x as number) + (c.w as number) > dw || (c.y as number) + (c.h as number) > dh)) fail('document.crop', 'outside canvas');
  }
  if(Object.hasOwn(d,'background')||d.presentationShadow){
    const c=d.crop as {x:number;y:number;w:number;h:number}|null;
    presentationGeometry(c?Math.floor(c.x+c.w)-Math.ceil(c.x):dw,c?Math.floor(c.y+c.h)-Math.ceil(c.y):dh,d.background as EditorDocument['background'],d.presentationShadow as boolean|undefined);
  }
  if (!Array.isArray(d.annotations) || d.annotations.length>10000) fail('document.annotations', 'annotations limit: 10000 maximum');
  const ids = new Set<string>(); let count = 0;
  Array.from(d.annotations).forEach((v, i) => {
    const a = annotation(v, `document.annotations[${i}]`);
    if (ids.has(a.id as string)) fail(`document.annotations[${i}].id`, 'duplicate id');
    ids.add(a.id as string);
    if (a.type === 'counter' && a.number !== ++count) fail(`document.annotations[${i}].number`, 'counters must be sequential');
  });
}
/** Validate before stringify: NaN/undefined must not silently become null/disappear. */
const MAX_JSON=96*1024*1024;
function dimensions(w:number,h:number):void{if(w>16384||h>16384||w*h>67108864)fail('dimensions','16384 px / 64 Mpx maximum');}
function bounded(json:string):string{if(json.length>MAX_JSON || new TextEncoder().encode(json).length>MAX_JSON)fail('root','file limit: 96 Mo maximum');return json;}
export function serialize(file: PshotFile): string { validate(file); return bounded(JSON.stringify(file)); }
export function parse(json: string): PshotFile {
  bounded(json);
  let value: unknown;
  try { value = JSON.parse(json); } catch { fail('root', 'invalid JSON'); }
  validate(value); return value;
}
