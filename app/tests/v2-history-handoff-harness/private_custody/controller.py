"""Inert-only history controller; status never invents child/Store receipts.
--witness spends exactly one real Rust child, permanently STOP on first failure.
--flow is a separate explicitly requested S/R/A/B inert campaign; never an app.
"""
from pathlib import Path
import argparse, hashlib, json, os, time
from native import Native,FIXTURE,OUT,HERE,digest
from sender_broker import run_owned_inert,publish_file
from plan import NativeHistoryPlan
ROOT=HERE.parents[3]
def source_paths():
    groups=[('app/src-tauri/src',['lib.rs','project.rs','project_background.rs','history_store.rs','history_policy.rs','history_purge.rs','history_adapter.rs','history_runtime.rs','history_witness.rs','test_webview_profile.rs','test_diagnostic.rs','test_history_handoff.rs']),('app/tests/v2-history-handoff-harness',['lib.rs','owner_process.rs','Cargo.toml','Cargo.lock','prepare.ts','controller.py','controller_tests.py','run.py']),('app/tests/v2-history-handoff-integration-harness',['offline.rs','core_tests.rs','controller.py','run.py','integration_red.py'])]
    return [ROOT/d/n for d,ns in groups for n in ns]
def sources():return {str(p.relative_to(ROOT)).replace('\\','/'):digest(p) for p in source_paths()}
def require(v,msg):
    if not v:raise RuntimeError(msg)
def checked_build():
    b=json.loads((OUT/'build.json').read_text())
    require(b['exit_code']==0 and digest(FIXTURE)==b['exe_sha256'],'unbuilt/drifted inert fixture')
    for p,h in b['frozen_sources'].items():require(digest(ROOT/p)==h,'build source drift: '+p)
    return b
def prepare_plan():
    checked_build()
    return NativeHistoryPlan(ROOT,FIXTURE,source_paths())
def launch(plan,g,payload=None,api_factory=Native):
    plan.fresh();trace=plan.run/g
    if g not in ('A','B'):trace.mkdir()
    a=api_factory(plan.frozen.candidate_sha256);sent=[];original=[]
    env={'GENERATION':g,'PSHOT_HANDOFF_RUN_TOKEN':plan.run.name}
    # The only authority is this retained in-memory process/context. No JSON adoption.
    def bind(ctx):
        plan.fresh();original.append(ctx.identity)
        obj={'recipient_pid':ctx.identity[0],'creation_filetime':ctx.identity[1],
             'parent_pid':ctx.parent_identity[0],'parent_filetime':ctx.parent_identity[1],
             'candidate_sha256':ctx.image_sha256,'source':plan.frozen.source,
             'generation':g,'token':plan.run.name}
        if g in ('A','B'):obj['payload']=json.loads(plan.issue(g,ctx.identity[0]))
        b=json.dumps(obj,separators=(',',':')).encode();sent.append(b)
        publish_file(trace/'bound-before-resume.json',{'pid':ctx.identity[0],'creation_filetime':ctx.identity[1],'payload_sha256':hashlib.sha256(b).hexdigest(),'bytes':len(b),'job_verified':True,'native_authorized':False})
        ctx.transport.send(b)
    published=[]
    def pub(r):
        publish_file(trace/'custody-exit.json',r)
        published.append(r)
    receipt=run_owned_inert(a,[str(FIXTURE)],pub,env=env,inherited_handles=(a.child_read,a.child_parent),before_resume=bind,after_resume=lambda ctx:None)
    require(published and published[0] is receipt,'exact in-memory completion required')
    require(receipt['cleanup_ok'] and receipt['original_handle_wait'] and receipt['job_active']==0 and receipt['exit_code']==0,'incomplete custody')
    require(json.loads((trace/'custody-exit.json').read_bytes())==receipt,'durable exit readback')
    w=json.loads((trace/'witness.json').read_bytes())
    require(w['pid']==original[0][0] and w['generation']==g and w['allowed_read_pipe'] and w['foreign_sentinel_absent'] and w['parent_live_before_after'],'real child identity/inheritance witness')
    if g not in ('A','B'):
        require(w['extra']['payload_sha256']==hashlib.sha256(sent[0]).hexdigest() and w['extra']['payload_count']==len(sent[0]) and w['extra']['eof'] is True,'exact pipe payload/count/EOF')
    else:
        require(w['extra']['binding']['sealed_sha256']==plan.seals[g] and w['extra']['png_decoded'] and w['extra']['project_validated'],'actual child admission/native validators')
    require(a.writer_count==len(sent[0]) and not a.owned,'writer count/owned resource closure')
    plan.fresh()
    return receipt,w

def flow(plan,launch_fn=launch):
    """Never catches a phase error to admit the next phase."""
    s,sw=launch_fn(plan,'S')
    r,rw=launch_fn(plan,'R')
    require(rw['extra']['independent_store_readback'] is True,'closed independent reader')
    manifest={**sw['extra']['seed'],'seeder_exit':s,'closed_parent_readback':True,'independent_reader_exit':r,'independent_reader_witness':rw}
    # This flag is derived from the completed R child above, not parent Store opens.
    dst=plan.run/'seed-manifest';dst.mkdir();publish_file(dst/'receipt.json',manifest)
    plan.seal_seed((dst/'receipt.json').read_bytes(),s)
    a,aw=launch_fn(plan,'A');plan.complete('A',a)
    b,bw=launch_fn(plan,'B');plan.complete('B',b)
    return {'run':str(plan.run),'A':a,'B':b,'native_authorized':False,'inert_flow_complete':True,'runtime_startup_stats_qualified':False,'effective_webview_profiles_qualified':False}

def status():
    b=checked_build();q=OUT/'qualification-success.json'
    return {'native_authorized':False,'actual_app_refused':True,'private_inert_fixture_built':True,'pipe_qualification_success_file_exists':q.exists(),'flow_available':True,'flow_native_executed':(OUT/'flow-success.json').exists(),'runtime_startup_stats_qualified':False,'effective_webview_profiles_qualified':False,'build_sha256':b['exe_sha256']}
def main():
    p=argparse.ArgumentParser();p.add_argument('mode',choices=['status','witness','flow']);a=p.parse_args()
    if a.mode=='status':print(json.dumps(status(),indent=2));return
    if a.mode=='flow':require((OUT/'qualification-success.json').is_file(),'qualified pipe prerequisite; no retry after failure')
    marker=OUT/('qualification-attempt.json' if a.mode=='witness' else 'flow-attempt.json')
    publish_file(marker,{'native_authorized':False,'mode':a.mode,'attempt_ns':time.time_ns()})
    plan=prepare_plan()
    try:
        if a.mode=='witness':
            e,w=launch(plan,'W');result={'run':str(plan.run),'exit':e,'witness':w,'native_authorized':False,'real_inert_children':1}
        else:result=flow(plan)
        publish_file(OUT/('qualification-success.json' if a.mode=='witness' else 'flow-success.json'),result)
        print(json.dumps(result,indent=2))
    except BaseException as error:
        publish_file(OUT/('qualification-failure.json' if a.mode=='witness' else 'flow-failure.json'),{'error':repr(error),'notes':getattr(error,'__notes__',[]),'run':str(plan.run),'STOP':True,'native_authorized':False})
        raise
if __name__=='__main__':main()
