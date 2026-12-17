"""Replay actual tick/worker/callback/publication with explicit OS/Tauri/codec doubles."""
from pathlib import Path
import subprocess,sys,json,hashlib
APP=Path(__file__).resolve().parents[2]
mode=sys.argv[1]
OUT=APP/'tests/out/v3-i06-scroll-failure'/('boundary-'+mode)
OUT.mkdir(parents=True,exist_ok=False)
SRC=APP/'tests/out/v3-i06-scroll-failure/red-explained' if mode=='red' else APP/'src-tauri/src'
s=(SRC/'scroll_capture.rs').read_text(encoding='utf-8')
def extract(s,n):
    start=s.index('fn '+n+'(');opening=s.index('{',start);end=opening+1;depth=1
    while depth:depth+=(s[end]=='{')-(s[end]=='}');end+=1
    return s[start:end].replace('fn ','pub(super) fn ',1)
names=['is_current','gui','region','fail','process_sample','tick','stop','publish_ready','cancel','hide_hud','join_worker','worker_busy']
paths='\n'.join('#[path="'+(SRC/f).as_posix()+'"] mod '+m+';' for f,m in [('scroll_auto.rs','auto'),('scroll_clock.rs','clock'),('scroll_stitch.rs','scroll_stitch')])
template=Path(__file__).with_name('p1_boundary.rs.in').read_text(encoding='utf-8')
template=template.replace('use auto::Auto; use clock::Clock;','use auto::Auto; use clock::Clock;\nstatic FRAMES:Mutex<Vec<Vec<u8>>>=Mutex::new(Vec::new());\nstatic RASTER:Mutex<Option<scroll_stitch::Raster>>=Mutex::new(None);')
template=template.replace('Ok(oracle(20).chunks_exact(3)', 'let rgb={let mut f=FRAMES.lock().unwrap();if f.is_empty(){oracle(20)}else{f.remove(0)}};Ok(rgb.chunks_exact(3)')
template=template.replace('encode_delivery(_:scroll_stitch::Raster)', 'encode_delivery(raster:scroll_stitch::Raster)')
template=template.replace('NOW.store(CODEC_RETURN.load(Ordering::SeqCst),Ordering::SeqCst);Ok((vec![1],vec![2]))','*RASTER.lock().unwrap()=Some(raster);NOW.store(CODEC_RETURN.load(Ordering::SeqCst),Ordering::SeqCst);Ok((vec![1],vec![2]))')
template=template.replace('CODEC_RETURN.store(400,Ordering::SeqCst);let clock=', 'CODEC_RETURN.store(400,Ordering::SeqCst);FRAMES.lock().unwrap().clear();RASTER.lock().unwrap().take();let clock=')
template+='''
#[test]fn i06_real_tick_discards_partial_pending_and_publishes_exactly_once(){
 let(a,c)=setup(200,None);
 {let mut g=a.st.scroll.lock().unwrap();let s=g.as_mut().unwrap();let mut core=Auto::new(scroll_stitch::Axis::Vertical,64,160,0);for t in [0,100]{product::process_sample(&mut core,t,oracle(0),None).unwrap();}s.core=Some(core);}
 let mut partial=oracle(20);partial[150*64*3..].fill(255);
 *FRAMES.lock().unwrap()=vec![partial,oracle(40),oracle(40)];
 for t in [200,300]{NOW.store(t,Ordering::SeqCst);assert!(c.admit(t));product::tick(&a,"1","owner",c.clone());drain(&a);let g=a.st.scroll.lock().unwrap();let s=g.as_ref().unwrap();assert!(!s.failed,"actual worker callback failed at {t}: {:?}",s.error);assert_eq!(PUSHES.load(Ordering::SeqCst),0);}
 NOW.store(350,Ordering::SeqCst);product::stop(&a,&WebviewWindow,"1".into()).unwrap();
 NOW.store(400,Ordering::SeqCst);assert!(c.admit(400));product::tick(&a,"1","owner",c.clone());drain(&a);
 assert_eq!(GRABS.load(Ordering::SeqCst),3);assert_eq!(PUSHES.load(Ordering::SeqCst),1);assert!(a.st.scroll.lock().unwrap().is_none());
 let r=RASTER.lock().unwrap().take().unwrap();assert_eq!((r.width,r.height),(64,200));let mut expected=oracle(0);expected.extend_from_slice(&oracle(40)[120*64*3..]);assert_eq!(r.rgb,expected);
 product::tick(&a,"1","owner",c);drain(&a);assert_eq!(PUSHES.load(Ordering::SeqCst),1);
}
'''
template+='''
#[test]fn i06_lost_current_overlap_discards_even_a_valid_committed_prefix(){
 let(a,c)=setup(400,None);assert!(a.st.scroll.lock().unwrap().as_ref().unwrap().core.as_ref().unwrap().moves>0);
 *FRAMES.lock().unwrap()=vec![oracle(300)];
 assert!(c.admit(400));product::tick(&a,"1","owner",c);drain(&a);
 let g=a.st.scroll.lock().unwrap();let s=g.as_ref().unwrap();assert!(s.failed);assert!(s.core.is_none());
 assert_eq!(s.error.as_deref(),Some("Contenu instable ou raccord perdu : session abandonnée, aucun résultat publié."));
 assert_eq!(PUSHES.load(Ordering::SeqCst),0);assert!(RASTER.lock().unwrap().is_none());
}
'''
fixture=template.replace('__PATHS__',paths).replace('__PRODUCT__','\n'.join(extract(s,n)for n in names))
rs=OUT/'boundary.rs';rs.write_text(fixture,encoding='utf-8');exe=OUT/'boundary.exe'
commands=[]
def run(args,log):
    p=subprocess.run([str(a)for a in args],cwd=APP,capture_output=True,text=True,encoding='utf-8',errors='replace',timeout=180)
    (OUT/log).write_text(p.stdout+p.stderr,encoding='utf-8');commands.append({'args':[str(a)for a in args],'exit':p.returncode,'log':log});print(log,p.returncode,p.stdout+p.stderr);return p.returncode
c=run(['rustc','--edition=2021','--test',rs,'-o',exe],'compile.log')
r=run([exe,'--nocapture','--test-threads=1'],'tests.log')if c==0 else c
(OUT/'receipt.json').write_text(json.dumps({'native':False,'source_dir':str(SRC),'sha256':{f:hashlib.sha256((SRC/f).read_bytes()).hexdigest()for f in ['scroll_auto.rs','scroll_capture.rs','scroll_clock.rs','scroll_stitch.rs']},'commands':commands},indent=2))
sys.exit(r)
