// Read-only probe of the ACTUAL decoded Editor state, never assignment JSON pixels.
// React internals are a diagnostic seam: fail closed if shape changes; live seam
// remains a separately unexecuted native gate until an authorized campaign.
export async function editorProbe(expected){
 const label=window.__TAURI_INTERNALS__.metadata.currentWindow.label;
 if(label!==expected.label)throw Error('report label mismatch');
 const assignment=await window.__TAURI_INTERNALS__.invoke('editor_pending');
 const imageId=typeof assignment==='number'?assignment:assignment&&'id' in assignment?assignment.id:assignment&&'json' in assignment?0:null;
 if(imageId!==expected.imageId)throw Error('report image identity mismatch');
 if(expected.path && assignment?.path!==expected.path)throw Error('report project path mismatch');
 let root;
 for(const el of document.querySelectorAll('*')){
  const key=Object.keys(el).find(k=>k.startsWith('__reactFiber$'));
  if(!key)continue;root=el[key];while(root.return)root=root.return;root=root.stateNode?.current;break;
 }
 if(!root)throw Error('active React root unavailable');
 const stack=[root],found=[];let count=0;
 while(stack.length){
  const fiber=stack.pop();if(++count>50000)throw Error('bounded fiber inventory exceeded');
  if(fiber.child)stack.push(fiber.child);if(fiber.sibling)stack.push(fiber.sibling);
  if(typeof fiber.type!=='function')continue;
  let hook=fiber.memoizedState,canvas,doc;let i=0;
  while(hook){if(++i>512)throw Error('bounded hook inventory exceeded');const v=hook.memoizedState;
   if(v instanceof HTMLCanvasElement)canvas=v;
   if(v?.present?.annotations && Number.isSafeInteger(v.present.w))doc=v.present;
   hook=hook.next;
  }
  if(canvas&&doc)found.push({canvas,doc});
 }
 if(found.length!==1)throw Error('unique active Editor decoded canvas/history required');
 const {canvas,doc}=found[0];
 const rgba=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
 let binary='';for(let i=0;i<rgba.length;i+=8192)binary+=String.fromCharCode(...rgba.subarray(i,i+8192));
 return {...expected,label,imageId,assignment,document:doc,page:{w:doc.w,h:doc.h,annotations:doc.annotations},w:canvas.width,h:canvas.height,rgba:btoa(binary),actualDecodedCanvas:true};
}
