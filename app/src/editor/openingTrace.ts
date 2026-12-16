/** Enabled only by the diagnostic assignment supplied by native PROMPTSHOT_TEST_OUT. */
export function createOpeningTrace(correlationId:string|undefined,captureId:number,now=()=>performance.now()) {
 if(!correlationId)return undefined;
 let active=true;
 const marks:Record<string,number>={};
 return {
  isCurrent(currentId:number){return active&&currentId===captureId;},
  mark(name:string){if(active&&marks[name]===undefined)marks[name]=now();},
  snapshot(currentId:number){return active&&currentId===captureId?{correlation_id:correlationId,capture_id:captureId,marks_ms:{...marks}}:undefined;},
  dispose(){active=false;},
 };
}
export type OpeningTrace=NonNullable<ReturnType<typeof createOpeningTrace>>;
