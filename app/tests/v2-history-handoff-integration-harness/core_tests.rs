#[cfg(test)]
mod integrated_contracts {
    use super::*;
    fn envelope(c:&offline::Campaign,g:&str,bytes:Vec<u8>)->OwnerEnvelope {
        OwnerEnvelope { recipient_pid:std::process::id(),sealed_sha256:digest(&bytes),receipt:bytes,
            predecessor:fs::read(c.run.join(if g=="A" {"seed-manifest/receipt.json"} else {"A/exit/receipt.json"})).unwrap() }
    }
    #[test]
    fn runtime_envelope_refusals_bind_actual_seed_and_current_guard() {
        let mut c=offline::Campaign::reserve().unwrap(); c.seed().unwrap();
        let bytes=c.issue("A").unwrap();let trace=c.run.join("A");let udf=trace.join("webview-data");
        let candidate=digest(&fs::read(std::env::current_exe().unwrap()).unwrap());
        assert!(validate_envelope(&trace,&udf,envelope(&c,"A",bytes.clone()),&candidate,utc_ms().unwrap()).is_ok());
        for field in ["root","trace","udf","generation","source","candidate_sha256","manifest_sha256","issued_ms","version","predecessor","nonce"] {
            let mut value:serde_json::Value=serde_json::from_slice(&bytes).unwrap();
            match field { "root"=>value[field]["path"]="C:/foreign".into(),"source"=>value[field]=serde_json::json!({}),"issued_ms"=>value[field]=i64::MAX.into(),"version"=>value[field]=2.into(),_=>value[field]="wrong".into() }
            let mutated=serde_json::to_vec(&value).unwrap();
            assert!(validate_envelope(&trace,&udf,envelope(&c,"A",mutated),&candidate,utc_ms().unwrap()).is_err(),"{field}");
        }
        let mut e=envelope(&c,"A",bytes.clone()); e.sealed_sha256="unsealed".into();
        assert!(validate_envelope(&trace,&udf,e,&candidate,utc_ms().unwrap()).is_err());
        for bad in [b"{}".to_vec(),b"{broken".to_vec(),vec![]] {
            assert!(validate_envelope(&trace,&udf,envelope(&c,"A",bad),&candidate,utc_ms().unwrap()).is_err());
        }
        let mut e=envelope(&c,"A",bytes.clone());e.predecessor.clear();
        assert!(validate_envelope(&trace,&udf,e,&candidate,utc_ms().unwrap()).is_err());
        assert!(validate_envelope(&trace,&c.run.join("B/webview-data"),envelope(&c,"A",bytes.clone()),&candidate,utc_ms().unwrap()).is_err());
        assert!(c.issue("B").is_err());
        assert!(!trace.join("consumed").exists());
    }
    #[test]
    fn actual_inherited_flag_pipe_admission_and_actor_witness() {
        use std::os::windows::io::{FromRawHandle,OwnedHandle,IntoRawHandle};
        type H=*mut std::ffi::c_void;
        #[repr(C)] struct Sa {size:u32,descriptor:*mut std::ffi::c_void,inherit:i32}
        #[link(name="kernel32")] extern "system" {
            fn CreatePipe(r:*mut H,w:*mut H,sa:*mut Sa,size:u32)->i32;
            fn WriteFile(h:H,b:*const u8,n:u32,written:*mut u32,overlapped:*mut std::ffi::c_void)->i32;
        }
        let mut c=offline::Campaign::reserve().unwrap();let seed=c.seed().unwrap();
        let bytes=c.issue("A").unwrap();let payload=serde_json::to_vec(&envelope(&c,"A",bytes.clone())).unwrap();
        assert!(payload.len()<65536);
        let(mut read,mut write)=(std::ptr::null_mut(),std::ptr::null_mut());
        let mut sa=Sa{size:std::mem::size_of::<Sa>() as u32,descriptor:std::ptr::null_mut(),inherit:1};
        assert_ne!(unsafe{CreatePipe(&mut read,&mut write,&mut sa,131072)},0);
        let r=unsafe{OwnedHandle::from_raw_handle(read)};let w=unsafe{OwnedHandle::from_raw_handle(write)};
        let writer=std::thread::spawn(move|| {let h=w.into_raw_handle();let owner=unsafe{OwnedHandle::from_raw_handle(h)};let mut wrote=0;
            assert_ne!(unsafe{WriteFile(h,payload.as_ptr(),payload.len() as u32,&mut wrote,std::ptr::null_mut())},0);assert_eq!(wrote as usize,payload.len());drop(owner);
        });
        let trace=c.run.join("A");let udf=trace.join("webview-data");
        fs::write(trace.join("diagnostic/session.witness"),format!("{}\n{}\n",std::process::id(),trace.display())).unwrap();
        let root=prepare(Some(&trace),Some(&udf),Some((r.into_raw_handle() as usize).to_string().into())).unwrap().unwrap();writer.join().unwrap();
        let store=Store::open(&root).unwrap();
        assert_eq!(attested_root(&store,&trace).unwrap(),Some(root.clone()));
        crate::history_witness::publish(&store,Some(&trace)).unwrap();
        let w:serde_json::Value=serde_json::from_slice(&fs::read(trace.join("actor-witness/history-root.json")).unwrap()).unwrap();
        assert_eq!(w["handoff"]["generation"],"A");assert_eq!(w["source"],"retained_store_root_handle");
        assert_eq!(store.read(&seed.ids[0]).unwrap().original,seed.png);
        assert!(crate::history_witness::publish(&store,Some(&trace)).is_err(),"published leaf collision");
        drop(store);c.complete("A").unwrap();
        let b=c.issue("B").unwrap();let candidate=digest(&fs::read(std::env::current_exe().unwrap()).unwrap());
        let a=validate_envelope(&c.run.join("B"),&c.run.join("B/webview-data"),envelope(&c,"B",b),&candidate,utc_ms().unwrap()).unwrap();
        let store=Store::open(&root).unwrap();validate_store(&store,&a).unwrap();
        assert_eq!(store.read(&seed.ids[0]).unwrap().original,seed.png);drop(store);
        assert!(fs::rename(&root,c.run.join("must-not-move")).is_err(),"retained read-only directory pin survives to actor");
        assert!(fs::OpenOptions::new().write(true).create_new(true).open(trace.join("consumed")).is_err(),"one-use burn survives closed Store");
        // Exercise actual worker startup purge, never call purge/delete directly.
        use crate::history_runtime as rt;
        let actor_root=root.clone();
        let runtime=rt::Runtime::start(move||Ok(actor_root),rt::system_clock).unwrap();
        match runtime.request(rt::Request::Stats).unwrap().wait().unwrap() {
            rt::Reply::Stats(stats)=>assert_eq!(stats.entries,2),_=>panic!("Stats barrier"),
        }
        assert!(runtime.request(rt::Request::Read(seed.ids[0].clone())).unwrap().wait().is_err());
        for id in seed.ids.iter().skip(1) {assert!(runtime.request(rt::Request::Restore(id.clone())).unwrap().wait().is_ok());}
        assert_eq!(runtime.status().purge.erased,1);
        drop(runtime);

    }
}
