#[path="__POOL_SOURCE__"] mod pool;
use pool::Pool;
use std::{cell::{Cell,RefCell},collections::HashSet};
#[derive(Clone)] struct Request(u64);
#[test] fn reentrant_success_deduplicates_capture_and_drains_multiple_requests(){ scenario(false,false,false); }
#[test] fn reentrant_failure_retains_all_capture_cards(){ scenario(true,false,false); }
#[test] fn close_during_creation_refuses_generation_without_assignment(){ scenario(false,true,false); }
#[test] fn release_during_creation_discards_unused_window(){ scenario(false,false,true); }
fn scenario(fail:bool,close:bool,release:bool){
 let p=Pool::default(); let creates=Cell::new(0); let inside=Cell::new(false);
 let windows=RefCell::new(HashSet::<String>::new()); let owners=RefCell::new(HashSet::new());
 let cards=RefCell::new(HashSet::from([7,8])); let consumed=RefCell::new(Vec::new());
 let replies=RefCell::new(Vec::new()); let destroyed=RefCell::new(Vec::new());
 p.warm();
 p.drive(||{let n=creates.get()+1;creates.set(n);format!("editor-{n}")},|label|{
   assert!(!inside.replace(true),"concurrent/reentrant creation");
   assert!(p.try_inspect(),"mutex held during native creation");
   assert!(!p.begin_external("project".into()),"unknown concurrent project creation admitted");
   if creates.get()==1 {if release {p.release();} else {for id in [7,7,8]{p.enqueue(Request(id));}}}
   // Reentrant prewarm/driver must be a no-op, not another builder.
   p.drive(||panic!("second creator"), |_|panic!("second build"), |_|false, |_,_,_|Ok(()), |_,_|{}, |_|{}, |_|false);
   if close {p.forget(label);}
   inside.set(false);
   if fail{Err("injected build refusal".into())}else{windows.borrow_mut().insert(label.into());Ok(())}
 },|l|windows.borrow().contains(l),|r,label,_|{
   assert!(windows.borrow().contains(label));
   if owners.borrow_mut().insert(r.0){assert!(cards.borrow_mut().remove(&r.0));consumed.borrow_mut().push(r.0);}
   Ok(())
 },|r,result|replies.borrow_mut().push((r.0,result)),|l|{windows.borrow_mut().remove(l);destroyed.borrow_mut().push(l.to_string());}, |r|owners.borrow().contains(&r.0));
 assert_eq!(creates.get(),if fail||close||release{1}else{2});
 if release{assert!(windows.borrow().is_empty());assert_eq!(destroyed.borrow().len(),1);assert!(replies.borrow().is_empty());}
 else {assert_eq!(replies.borrow().len(),3);assert!(replies.borrow().iter().all(|(_,r)|r.is_ok()==(!fail&&!close)));
 if fail||close{assert_eq!(cards.borrow().len(),2);assert!(consumed.borrow().is_empty());assert!(windows.borrow().is_empty());}
 else{assert_eq!(*consumed.borrow(),vec![7,8]);assert!(cards.borrow().is_empty());}}
 assert!(p.try_inspect()); assert!(p.begin_external("later".into()));p.release_external_builder("later");assert!(p.finish_external("later"));
}
#[test] fn ready_pool_is_reused_without_creation(){
 let p=Pool::default(); let n=Cell::new(0);let assigned=RefCell::new(Vec::new());
 p.warm();
 p.drive(||{n.set(n.get()+1);"editor-1".into()}, |_|Ok(()), |_|true, |_:&Request,_,_|Ok(()), |_,_|{}, |_|{}, |_|false);
 p.enqueue(Request(1));
 p.drive(||panic!("should reuse"), |_|panic!("should reuse"), |_|true, |_:&Request,l,pooled|{assigned.borrow_mut().push((l.to_string(),pooled));Ok(())}, |_,r|assert!(r.is_ok()), |_|{}, |_|false);
 assert_eq!(n.get(),1);assert_eq!(*assigned.borrow(),vec![("editor-1".into(),true)]);
}
#[test] fn assignment_refusal_completes_once_and_cleans_candidate(){
 let p=Pool::default();p.enqueue(Request(9));let replies=Cell::new(0);let destroyed=Cell::new(0);
 p.drive(||"editor-1".into(), |_|Ok(()), |_|true, |_:&Request,_,_|Err("emit refusal".into()), |_,r|{assert!(r.is_err());replies.set(replies.get()+1);}, |_|destroyed.set(destroyed.get()+1), |_|false);
 assert_eq!(replies.get(),1);assert_eq!(destroyed.get(),1);
}
#[test] fn external_generation_survives_driver_release_and_rejects_stale_finish(){
 let p:Pool<Request>=Pool::default();
 assert!(p.begin_external("editor-1".into()));
 p.release_external_builder("editor-1");
 assert!(!p.begin_external("editor-2".into()));
 p.forget("other");assert!(p.admit_external("editor-1",||{}));
 p.forget("editor-1");
 assert!(!p.admit_external("editor-1",||panic!("cancelled publication")));
 assert!(!p.finish_external("other"));
 assert!(!p.finish_external("editor-1"));
 assert!(p.begin_external("editor-2".into()));
 p.release_external_builder("editor-2");
 assert!(!p.finish_external("editor-1"));
 assert!(p.admit_external("editor-2",||{}));assert!(p.finish_external("editor-2"));
}
#[test] fn external_publication_and_concurrent_forget_are_serialized(){
 use std::sync::{Arc,mpsc};
 let p:Arc<Pool<Request>>=Arc::new(Pool::default());
 assert!(p.begin_external("editor-1".into()));p.release_external_builder("editor-1");
 let (entered,rx)=mpsc::channel();let other=p.clone();
 let join=std::thread::spawn(move||{rx.recv().unwrap();other.forget("editor-1");});
 assert!(p.admit_external("editor-1",||{assert!(!p.try_inspect());entered.send(()).unwrap();}));
 join.join().unwrap();
 assert!(!p.finish_external("editor-1"));
}
