import {describe,it,expect} from 'vitest';
import {createDocument} from './model/ops';
import {createHistory,push,undo,redo} from './model/history';
import {createWorkspace,addWorkspaceImages,setWorkspaceCrop,moveWorkspaceImage,reorderWorkspaceImage,worldToViewport,viewportToWorld,workspaceBounds,workspaceDocumentForLegacySave} from './workspace';

import {workspaceDocumentForSave,worldCropGesture} from './workspace';

describe('SYNTH extensible workspace',()=>{
 it('persists the whole workspace extension and computes a negative world crop without clamping',()=>{
  const before=createWorkspace(createDocument({w:8,h:6,ref:'SYNTH:red'}));
  const crop=worldCropGesture({x:-20,y:-10},{x:12,y:14},null)!;
  expect(crop).toEqual({x:-20,y:-10,w:32,h:24});
  const saved=workspaceDocumentForSave(setWorkspaceCrop(before,crop));
  expect(createWorkspace(saved).crop).toEqual(crop);expect(saved.workspace).toEqual({version:1,imageOrder:[0]});
 });
 it('refuses silent legacy save loss of reordered images and out-of-raster crop',()=>{
  const doc={...createDocument({w:8,h:6,ref:'SYNTH:red'}),sources:[{w:2,h:2,ref:'SYNTH:blue',transform:[1,0,0,1,0,0] as const}]};
  const workspace=createWorkspace(doc);
  expect(workspaceDocumentForLegacySave(workspace)).toEqual(doc);
  expect(()=>workspaceDocumentForLegacySave(reorderWorkspaceImage(workspace,0,1))).toThrow('migration');
  expect(()=>workspaceDocumentForLegacySave(setWorkspaceCrop(workspace,{x:-2,y:0,w:2,h:2}))).toThrow('migration');
  const cropped=setWorkspaceCrop(workspace,{x:1,y:1,w:2,h:2});
  expect(workspaceDocumentForLegacySave(cropped).crop).toEqual(cropped.crop);
 });
 it('copies gesture matrices so subsequent pointer updates cannot mutate undo snapshots',()=>{
  const workspace=createWorkspace(createDocument({w:2,h:2,ref:'SYNTH:red'}));
  const matrix:[number,number,number,number,number,number]=[1,0,0,1,-10,-20];
  const moved=moveWorkspaceImage(workspace,0,matrix);matrix[4]=999;
  expect(moved.document.image.transform[4]).toBe(-10);
 });
 it('adds independently transformed sources without allocating or growing a giant raster',()=>{
  const before=createWorkspace(createDocument({w:8,h:6,ref:'SYNTH:red'}));
  const added=addWorkspaceImages(before,[{w:2,h:2,ref:'SYNTH:blue',transform:[1,0,0,1,-1000000,2000000]}]);
  expect(added.imageOrder).toEqual([0,1]);expect([added.document.w,added.document.h]).toEqual([8,6]);
  expect(added.document.image).toBe(before.document.image);expect(added.document.sources![0].ref).toBe('SYNTH:blue');
  expect(before.document.sources).toBeUndefined();
  expect(()=>addWorkspaceImages(before,[{w:0,h:2,ref:'bad',transform:[1,0,0,1,0,0]}])).toThrow();
 });
 it('keeps a world crop outside original edges non-destructively and undoable',()=>{
  const before=createWorkspace(createDocument({w:8,h:6,ref:'SYNTH:red'}));
  const after=setWorkspaceCrop(before,{x:-100,y:-20,w:4,h:3});
  expect(after.crop).toEqual({x:-100,y:-20,w:4,h:3});expect(after.document).toBe(before.document);
  expect(undo(push(createHistory(before),after)).present).toBe(before);
  expect(setWorkspaceCrop(after,null).crop).toBeNull();
  expect(()=>setWorkspaceCrop(before,{x:0,y:0,w:-1,h:2})).toThrow();
 });
 it('includes off-raster annotations and affine stroke overhang in useful content bounds',()=>{
  const doc={...createDocument({w:8,h:6,ref:'SYNTH:red'}),annotations:[{id:'outside',type:'line' as const,start:{x:-10,y:-10},end:{x:-8,y:-8},transform:[2,0,0,3,0,0] as const,thickness:2,opacity:1,color:'#ffffff' as const}]};
  expect(workspaceBounds(createWorkspace(doc))).toEqual({x:-22,y:-33,w:30,h:39});
 });
 it('keeps source identity and all data when reordering overlapping originals, undo and redo',()=>{
  const doc={...createDocument({w:8,h:6,ref:'SYNTH:red'}),sources:[{w:2,h:2,ref:'SYNTH:blue',transform:[1,0,0,1,0,0] as const}]};
  const before=createWorkspace(doc),after=reorderWorkspaceImage(before,0,1);
  expect(after.imageOrder).toEqual([1,0]);expect(after.document).toBe(doc);
  const history=push(createHistory(before),after);
  expect(undo(history).present).toBe(before);expect(redo(undo(history)).present).toBe(after);
  expect(()=>reorderWorkspaceImage(before,0,2)).toThrow();
 });
 it('maps negative world points through a separate camera, invertibly',()=>{
  const camera={x:32,y:-18,zoom:0.25},point={x:-1234,y:987};
  expect(viewportToWorld(worldToViewport(point,camera),camera)).toEqual(point);
  expect(worldToViewport({x:0,y:0},camera)).toEqual({x:32,y:-18});
  expect(()=>viewportToWorld(point,{...camera,zoom:0})).toThrow();
 });
 it('moves originals beyond negative raster edges without changing their pixels or camera',()=>{
  const doc=createDocument({w:8,h:6,ref:'SYNTH:red'}),before=createWorkspace(doc);
  const moved=moveWorkspaceImage(before,0,[1,0,0,1,-1000000,-20]);
  expect(moved.document.image).toEqual({...doc.image,transform:[1,0,0,1,-1000000,-20]});
  expect([moved.document.w,moved.document.h]).toEqual([8,6]);
  expect(moved.camera).toBe(before.camera);expect(before.document).toBe(doc);
  expect(workspaceBounds(moved)).toEqual({x:-1000000,y:-20,w:8,h:6});
 });
});
