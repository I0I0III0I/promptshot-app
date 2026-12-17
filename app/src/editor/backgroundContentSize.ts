import {createWorkspace,workspaceBounds} from './workspace';
import type {EditorDocument} from './model/types';
/** Same whole-pixel frontier as workspace export, independent of camera/document canvas. */
export function backgroundContentSize(doc:EditorDocument){
 const r=doc.crop??workspaceBounds(createWorkspace(doc));
 const left=doc.crop?Math.ceil(r.x):Math.floor(r.x),top=doc.crop?Math.ceil(r.y):Math.floor(r.y);
 return {w:(doc.crop?Math.floor(r.x+r.w):Math.ceil(r.x+r.w))-left,h:(doc.crop?Math.floor(r.y+r.h):Math.ceil(r.y+r.h))-top};
}
