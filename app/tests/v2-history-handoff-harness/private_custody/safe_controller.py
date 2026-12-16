"""Current controller entry: safe transport-retention overlay, no W replay.
Historical controller/native/build sources and W executable remain immutable.
"""
import argparse,json,time
import controller as B
from safe_native import Native
from sender_broker import publish_file

def check_overlay():
    m=json.loads((B.OUT/'safe-overlay.json').read_bytes())
    for p,h in m['sources'].items():B.require(B.digest(B.ROOT/p)==h,'safe overlay drift: '+p)
    B.checked_build()
    return m

def launch(plan,g):
    check_overlay()
    result=B.launch(plan,g,api_factory=Native)
    check_overlay()
    return result

def status():
    check_overlay();s=B.status()
    s.update(current_entry='safe_controller.py',active_writer_transport_retention_guard=True,overlay_native_child_executed=False,flow_qualified=False)
    return s

def main():
    p=argparse.ArgumentParser();p.add_argument('mode',choices=['status','flow']);a=p.parse_args()
    if a.mode=='status':print(json.dumps(status(),indent=2));return
    check_overlay();B.require((B.OUT/'qualification-success.json').is_file(),'one real pipe qualification required')
    publish_file(B.OUT/'flow-attempt.json',{'native_authorized':False,'mode':'safe-inert-flow','attempt_ns':time.time_ns()})
    plan=B.prepare_plan()
    try:
        r=B.flow(plan,launch_fn=launch)
        check_overlay();publish_file(B.OUT/'flow-success.json',r);print(json.dumps(r,indent=2))
    except BaseException as e:
        publish_file(B.OUT/'flow-failure.json',{'error':repr(e),'notes':getattr(e,'__notes__',[]),'run':str(plan.run),'STOP':True,'native_authorized':False})
        raise
if __name__=='__main__':main()
