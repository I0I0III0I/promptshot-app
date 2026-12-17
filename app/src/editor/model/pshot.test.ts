import { describe, expect, it } from 'vitest';
import { parse, serialize, type PshotFile } from './pshot';
import { sample } from './testFixtures';
import { crop, flip, resize, rotate } from './ops';

const png = 'iVBORw0KGgoAAAANSUhEUgAAAMgAAABkCAYAAADDhn8LAAAAZUlEQVR4nO3BMQEAAADCoPVPbQwfoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAoIsBOPMAAbrqgvMAAAAASUVORK5CYII=';
const file = (): PshotFile => ({ format: 'pshot', version: 1, image: { w: 200, h: 100, png }, document: crop(resize(flip(rotate(sample()), 'horizontal'), 300, 400), { x: 5, y: 10, w: 200, h: 300 }) });
function mutated(change: (value: any) => void): string {
  const value = JSON.parse(JSON.stringify(file())); change(value); return JSON.stringify(value);
}
describe('pshot v1', () => {
  it('round trips explicit workspace extension with world crop and image order; rejects malformed permutations',()=>{
    const f:any=file();f.document.sources=[{...f.document.image,ref:`data:image/png;base64,${png}`}];
    f.document.workspace={version:1,imageOrder:[1,0]};f.document.crop={x:-120,y:-40,w:500,h:200};
    expect(parse(serialize(f))).toEqual(f);
    for(const imageOrder of [[0,0],[0],[0,2],[-1,0],[0,1.5]]){const bad=structuredClone(f);bad.document.workspace.imageOrder=imageOrder;expect(()=>serialize(bad)).toThrow();}
    const bad=structuredClone(f);bad.document.workspace.version=2;expect(()=>serialize(bad)).toThrow();
    delete bad.document.workspace;expect(()=>serialize(bad)).toThrow(/outside/);
  });
  it('round trips outline radius without upgrading version or materializing absent legacy fields', () => {
    const legacy=file();
    expect(parse(serialize(legacy))).toEqual(legacy);
    for (const radius of [0, 4, 0.5, 20]) {
      const styled={...legacy,document:{...legacy.document,annotations:legacy.document.annotations.map(a=>a.type==='rect'?{...a,radius}:a)}};
      expect(parse(serialize(styled))).toEqual(styled);
      expect(parse(serialize(styled)).version).toBe(1);
    }
  });
  it('rejects invalid or misplaced rectangle radius on both parse and serialize', () => {
    for (const radius of [-1, 21, NaN, Infinity, null, '4', true, undefined]) {
      const f:any=file();f.document.annotations.find((a:any)=>a.type==='rect').radius=radius;
      expect(()=>serialize(f),String(radius)).toThrow();
      if (radius !== undefined) expect(()=>parse(JSON.stringify(f)),String(radius)).toThrow();
    }
    for (const type of ['ellipse']) {
      expect(()=>parse(mutated(f=>{f.document.annotations.find((a:any)=>a.type===type).radius=4;}))).toThrow();
    }
  });
  it('round trips bounded layer names and filled radius; preserves absent legacy fields',()=>{
    const f=file();
    const named={...f,document:{...f.document,image:{...f.document.image,name:'Capture été'},sources:[{...f.document.image,ref:`data:image/png;base64,${png}`,name:'Image ajoutée'}],annotations:f.document.annotations.map(a=>({...a,name:`Calque ${a.id}`,...(a.type==='rectFill'?{radius:20}:{})}))}};
    expect(parse(serialize(named))).toEqual(named);
    expect(Object.hasOwn(parse(serialize(f)).document.image,'name')).toBe(false);
    for(const name of ['', ' ', 'x'.repeat(129), 'line\nbreak', null, 7, undefined]) {
      for(const target of ['annotation','image','source']) {
        const bad:any=structuredClone(named);const item=target==='annotation'?bad.document.annotations[0]:target==='image'?bad.document.image:bad.document.sources[0];item.name=name;
        expect(()=>serialize(bad)).toThrow();
        if(name!==undefined)expect(()=>parse(JSON.stringify(bad))).toThrow();
      }
    }
    for(const radius of [-1,21,null,'4']){const bad:any=structuredClone(named);bad.document.annotations.find((a:any)=>a.type==='rectFill').radius=radius;expect(()=>serialize(bad)).toThrow();}
  });
  it('round trips optional original sources without flattening legacy objects',()=>{
    const original=file();const combined={...original,document:{...original.document,sources:[{w:200,h:100,ref:`data:image/png;base64,${png}`,transform:[1,0,0,1,300,0] as const}]}};
    expect(parse(serialize(combined))).toEqual(combined);
    for(const ref of ['https://external/image.png','data:image/svg+xml;base64,AAAA','data:image/png;base64,AAAA']){
      expect(()=>serialize({...combined,document:{...combined.document,sources:[{...combined.document.sources[0],ref}]}})).toThrow();
    }
  });
  it('bounds embedded sources and total decoded pixels before decode',()=>{
    for(const [w,h,count] of [[16385,1,1],[8192,8192,3]]){
      const f=file();
      expect(()=>serialize({...f,document:{...f.document,sources:Array.from({length:count},()=>({w,h,ref:'data:image/jpeg;base64,/9j/',transform:[1,0,0,1,0,0] as const}))}})).toThrow(/limit|maximum/i);
    }
  });
  it('bounds annotation text and total object count',()=>{
    expect(()=>parse(mutated(f=>{f.document.annotations.find((a:any)=>a.type==='text').text='x'.repeat(1000001);}))).toThrow(/limit|maximum/i);
    const f=file();const rect=f.document.annotations[0];
    expect(()=>serialize({...f,document:{...f.document,annotations:Array.from({length:10001},(_,i)=>({...rect,id:`r${i}`}))}})).toThrow(/limit|maximum/i);
  });
  it('round trips every type and preset, unicode, transforms, crop and exact source bytes', () => {
    const original = file();
    expect(parse(serialize(original))).toEqual(original);
    expect(serialize(parse(serialize(original)))).toBe(serialize(original));
  });
  it('accepts an untransformed document without crop and optional opacity in hex', () => {
    const d = sample();
    const source = { ...file(), document: { ...d, annotations: d.annotations.map(a => ({ ...a, color: '#1234' as const })) } };
    expect(parse(serialize(source))).toEqual(source);
  });
  it('rejects future and other unsupported versions clearly', () => {
    expect(() => parse(mutated(f => { f.version = 2; }))).toThrow(/version.*2.*future/i);
    expect(() => parse(mutated(f => { f.version = 0; }))).toThrow(/version/i);
  });
  it.each([
    ['format', (f: any) => { f.format = 'other'; }],
    ['extra root key', (f: any) => { f.extra = 1; }],
    ['missing crop', (f: any) => { delete f.document.crop; }],
    ['image mismatch', (f: any) => { f.image.w = 201; }],
    ['PNG mismatch', (f: any) => { f.image.w = f.document.image.w = 201; }],
    ['base64', (f: any) => { f.image.png = 'not base64'; }],
    ['non PNG bytes', (f: any) => { f.image.png = 'aGVsbG8='; }],
    ['truncated PNG', (f: any) => { f.image.png = png.slice(0, 60); }],
    ['invalid dimensions', (f: any) => { f.document.h = -1; }],
    ['singular transform', (f: any) => { f.document.image.transform = [0, 0, 0, 0, 0, 0]; }],
    ['transform length', (f: any) => { f.document.annotations[0].transform.push(0); }],
    ['duplicate ids', (f: any) => { f.document.annotations[1].id = f.document.annotations[0].id; }],
    ['invalid type', (f: any) => { f.document.annotations[0].type = 'video'; }],
    ['extra annotation key', (f: any) => { f.document.annotations[0].unknown = true; }],
    ['bad color', (f: any) => { f.document.annotations[0].color = 'red'; }],
    ['bad opacity', (f: any) => { f.document.annotations[0].opacity = 2; }],
    ['negative thickness', (f: any) => { f.document.annotations[0].thickness = -1; }],
    ['out of bounds crop', (f: any) => { f.document.crop.x = 400; }],
    ['counter number', (f: any) => { f.document.annotations.find((a: any) => a.type === 'counter').number = 7; }],
    ['arrow style', (f: any) => { f.document.annotations.find((a: any) => a.type === 'arrow').style = 'unknown'; }],
    ['text style', (f: any) => { f.document.annotations.find((a: any) => a.type === 'text').style = 'unknown'; }],
    ['empty path', (f: any) => { f.document.annotations.find((a: any) => a.type === 'pencil').points = []; }],
    ['bad point', (f: any) => { f.document.annotations.find((a: any) => a.type === 'pencil').points[0].x = null; }],
    ['fractional blur radius', (f: any) => { f.document.annotations.find((a: any) => a.type === 'blur').radius = 1.5; }],
    ['fractional pixel block', (f: any) => { f.document.annotations.find((a: any) => a.type === 'pixelate').blockSize = 2.5; }],
    ['pixel block one', (f: any) => { f.document.annotations.find((a: any) => a.type === 'pixelate').blockSize = 1; }],
    ['oversized canvas', (f: any) => { f.document.w = 16385; }],
    ['oversized source', (f: any) => { f.image.w = f.document.image.w = 16385; }],
    ['blur mode', (f: any) => { f.document.annotations.find((a: any) => a.type === 'blur').mode = 'unknown'; }],
    ['pixel seed', (f: any) => { f.document.annotations.find((a: any) => a.type === 'pixelate').seed = 0.1; }],
  ])('strictly rejects %s', (_, change) => { expect(() => parse(mutated(change))).toThrow(); });
  it('rejects sparse in-memory arrays instead of silently writing nulls', () => {
    for (const target of ['matrix', 'annotations', 'points'] as const) {
      const f: any = file();
      if (target === 'matrix') delete f.document.image.transform[4];
      if (target === 'annotations') delete f.document.annotations[0];
      if (target === 'points') delete f.document.annotations.find((a: any) => a.type === 'pencil').points[0];
      expect(() => serialize(f), target).toThrow();
    }
  });
  it('rejects invalid JSON, null roots and invalid in-memory values before stringify can lose them', () => {
    expect(() => parse('{')).toThrow(/JSON/i);
    expect(() => parse('null')).toThrow();
    const bad = file();
    expect(() => serialize({ ...bad, document: { ...bad.document, w: Infinity } })).toThrow();
    expect(() => serialize({ ...bad, document: { ...bad.document, crop: undefined } } as unknown as PshotFile)).toThrow();
  });
});
