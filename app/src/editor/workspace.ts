import {imageLayers,placeImage} from './imageLayers';
import {transformPoint} from './model/ops';
import {arrowGeometry} from './arrowGeometry';
import {smoothStroke} from './strokeGeometry';
import type {Annotation,EditorDocument,Matrix,Point,Rect} from './model/types';

/** World coordinates are independent of both original raster and viewport.
 * Persist order/crop with workspaceDocumentForSave into the explicit optional
 * document.workspace v1 extension; camera is deliberately never persisted. */
export interface Workspace {
 readonly document:EditorDocument;
 readonly camera:{readonly x:number;readonly y:number;readonly zoom:number};
 /** Stable source ordinals, back to front; 0 always denotes document.image. */
 readonly imageOrder:readonly number[];
 readonly crop:Rect|null;
}
export function createWorkspace(document:EditorDocument):Workspace {
 return {document,camera:{x:0,y:0,zoom:1},imageOrder:document.workspace?.imageOrder??imageLayers(document).map((_,i)=>i),crop:document.crop};
}
/** Canonical document history includes persisted order/crop. Camera is UI-only. */
export function workspaceDocumentForSave(workspace:Workspace):EditorDocument {
 const layers=imageLayers(workspace.document),order=workspace.imageOrder;
 if(order.length!==layers.length||new Set(order).size!==layers.length||order.some(i=>!Number.isInteger(i)||i<0||i>=layers.length))throw Error('Invalid image order');
 setWorkspaceCrop(workspace,workspace.crop);
 return {...workspace.document,crop:workspace.crop,workspace:{version:1,imageOrder:[...order]}};
}
export function worldCropGesture(start:Point,end:Point,ratio:number|null):Rect|null {
 if(![start.x,start.y,end.x,end.y].every(Number.isFinite)||ratio!==null&&(!Number.isFinite(ratio)||ratio<=0))return null;
 let w=Math.abs(end.x-start.x),h=Math.abs(end.y-start.y);
 if(w<1||h<1)return null;
 if(ratio!==null){w=Math.max(w,h*ratio);h=w/ratio;}
 w=Math.round(w);h=Math.round(h);
 return {x:Math.round(end.x<start.x?start.x-w:start.x),y:Math.round(end.y<start.y?start.y-h:start.y),w,h};
}
export function addWorkspaceImages(workspace:Workspace,images:readonly EditorDocument['image'][]):Workspace {
 if(!images.length)return workspace;
 const doc=workspace.document,count=imageLayers(doc).length;
 if(count+images.length>257)throw new Error('Maximum 256 sources additionnelles');
 let pixels=imageLayers(doc).reduce((n,s)=>n+s.w*s.h,0);
 for(const s of images){
  if(!s.ref||![s.w,s.h].every(n=>Number.isSafeInteger(n)&&n>0&&n<=16384)||s.w*s.h>67108864)throw new Error('Invalid source dimensions');
  pixels+=s.w*s.h;if(pixels>134217728)throw new Error('Sources limit: 128 Mpx maximum');
 }
 let document:EditorDocument={...doc,sources:[...doc.sources??[],...images]};
 // Reuse the existing affine validator (including singular matrices), then copy
 // caller-owned transforms so later gesture scratch mutations cannot corrupt undo.
 document={...document,sources:document.sources!.map((s,i)=>i<count-1?s:{...s,transform:[...s.transform] as unknown as Matrix})};
 images.forEach((s,i)=>placeImage(document,count+i,s.transform));
 return {...workspace,document,imageOrder:[...workspace.imageOrder,...images.map((_,i)=>count+i)]};
}
export function setWorkspaceCrop(workspace:Workspace,crop:Rect|null):Workspace {
 if(crop&&(![crop.x,crop.y,crop.w,crop.h].every(Number.isFinite)||crop.w<=0||crop.h<=0))throw new Error('Invalid world crop');
 return {...workspace,crop:crop?{...crop}:null};
}
export function moveWorkspaceImage(workspace:Workspace,index:number,transform:Matrix):Workspace {
 const document=placeImage(workspace.document,index,[...transform] as unknown as Matrix);
 return document===workspace.document?workspace:{...workspace,document};
}
export function reorderWorkspaceImage(workspace:Workspace,ordinal:number,index:number):Workspace {
 const from=workspace.imageOrder.indexOf(ordinal);
 if(from<0||!Number.isInteger(index)||index<0||index>=workspace.imageOrder.length)throw new Error('Invalid image order');
 if(from===index)return workspace;
 const imageOrder=[...workspace.imageOrder];imageOrder.splice(index,0,...imageOrder.splice(from,1));
 return {...workspace,imageOrder};
}
/** Safe v1 bridge only; never save workspace.document directly after edits to
 * sidecar state. A schema migration is required for nonlegacy order/world crop. */
export function workspaceDocumentForLegacySave(workspace:Workspace):EditorDocument {
 const doc=workspace.document,r=workspace.crop;
 if(workspace.imageOrder.length!==imageLayers(doc).length||workspace.imageOrder.some((ordinal,i)=>ordinal!==i))throw new Error('Workspace image order requires .pshot schema migration');
 if(r&&(![r.x,r.y,r.w,r.h].every(Number.isFinite)||r.x<0||r.y<0||r.w<=0||r.h<=0||r.x+r.w>doc.w||r.y+r.h>doc.h))throw new Error('Workspace crop requires .pshot schema migration');
 return {...doc,crop:r?{...r}:null};
}
function validCamera(camera:Workspace['camera']):void {
 if(![camera.x,camera.y,camera.zoom].every(Number.isFinite)||camera.zoom<=0)throw new Error('Invalid camera');
}
export function worldToViewport(point:Point,camera:Workspace['camera']):Point {
 validCamera(camera);return {x:point.x*camera.zoom+camera.x,y:point.y*camera.zoom+camera.y};
}
export function viewportToWorld(point:Point,camera:Workspace['camera']):Point {
 validCamera(camera);return {x:(point.x-camera.x)/camera.zoom,y:(point.y-camera.y)/camera.zoom};
}
function rectangle(points:readonly Point[]):Rect {
 let x=Infinity,y=Infinity,r=-Infinity,b=-Infinity;
 for(const p of points){if(!Number.isFinite(p.x)||!Number.isFinite(p.y))throw new Error('Invalid workspace geometry');x=Math.min(x,p.x);y=Math.min(y,p.y);r=Math.max(r,p.x);b=Math.max(b,p.y);}
 return {x,y,w:r-x,h:b-y};
}
function corners(r:Rect):Point[]{return [{x:r.x,y:r.y},{x:r.x+r.w,y:r.y},{x:r.x,y:r.y+r.h},{x:r.x+r.w,y:r.y+r.h}];}
function annotationPoints(a:Annotation):Point[]{
 let points:readonly Point[],pad=0;
 switch(a.type){
  case 'arrow':{const g=arrowGeometry(a);points=[...g.shaftPoints,...g.heads.flatMap(h=>h.points)];pad=g.strokeWidth/2;break;}
  case 'line':points=arrowGeometry(a).points;pad=a.thickness/2;break;
  case 'pencil':points=smoothStroke(a.points,a.smoothing);pad=a.thickness/2;break;
  case 'highlighter':points=a.points;pad=a.thickness/2;break;
  case 'counter':points=corners({x:a.x-a.radius,y:a.y-a.radius,w:a.radius*2,h:a.radius*2});break;
  default:points=corners(a);pad=a.type==='rect'||a.type==='ellipse'?a.thickness/2:0;
 }
 if(!points.length)return [];
 const r=rectangle(points);
 // Rectangle enlarged locally, then affine transformed: conservative at shear/rotation,
 // never clips round strokes. Text is already clipped by drawText to its local box.
 return corners({x:r.x-pad,y:r.y-pad,w:r.w+2*pad,h:r.h+2*pad}).map(p=>transformPoint(a.transform,p));
}
export function workspaceBounds(workspace:Workspace):Rect {
 const points=imageLayers(workspace.document).flatMap(s=>corners({x:0,y:0,w:s.w,h:s.h}).map(p=>transformPoint(s.transform,p)));
 for(const a of workspace.document.annotations)points.push(...annotationPoints(a));
 return rectangle(points);
}
