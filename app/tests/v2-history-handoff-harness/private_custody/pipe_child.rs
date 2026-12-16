#![allow(dead_code,unused_imports)]
// Inert binary: no Tauri, GUI, clipboard, capture, editor, sockets or fallback.
#[path="../../../src-tauri/src/history_policy.rs"] mod history_policy;
#[path="../../../src-tauri/src/history_store.rs"] mod history_store;
mod admission;
mod project {
 include!("../../out/v2-history-final-preflight/offline-1793716642692451400/native_project_admission.rs");
 pub fn check(p:&std::path::Path) { read_project(p).unwrap(); }
}
use std::{ffi::c_void,fs,io::{Read,Write},path::{Path,PathBuf}};
use sha2::{Digest,Sha256};
type H=*mut c_void;
#[repr(C)] struct FT { lo:u32,hi:u32 }
#[repr(C)] struct PBI { exit:isize,peb:H,affinity:usize,priority:isize,pid:usize,parent:usize }
#[link(name="kernel32")] extern "system" {
 fn GetHandleInformation(h:H,flags:*mut u32)->i32;
 fn GetFileType(h:H)->u32;
 fn GetProcessId(h:H)->u32;
 fn GetProcessTimes(h:H,a:*mut FT,b:*mut FT,c:*mut FT,d:*mut FT)->i32;
 fn WaitForSingleObject(h:H,ms:u32)->u32;
 fn GetCurrentProcess()->H;
 fn GetLastError()->u32;
 fn CloseHandle(h:H)->i32;
}
#[link(name="ntdll")] extern "system" { fn NtQueryInformationProcess(h:H,c:u32,out:*mut PBI,size:u32,n:*mut u32)->i32; }
fn sha(b:&[u8])->String{format!("{:x}",Sha256::digest(b))}
fn num(k:&str)->u64{std::env::var(k).unwrap().parse().unwrap()}
fn owner(h:H,pid:u32,born:u64) {
 unsafe {
  assert_eq!(GetProcessId(h),pid);assert_eq!(WaitForSingleObject(h,0),258);
  let mut t:[FT;4]=std::array::from_fn(|_|FT{lo:0,hi:0});
  assert_ne!(GetProcessTimes(h,&mut t[0],&mut t[1],&mut t[2],&mut t[3]),0);
  assert_eq!(((t[0].hi as u64)<<32)|t[0].lo as u64,born);
  let mut p:PBI=std::mem::zeroed();let mut n=0;
  assert_eq!(NtQueryInformationProcess(GetCurrentProcess(),0,&mut p,std::mem::size_of::<PBI>() as u32,&mut n),0);
  assert_eq!(p.parent,pid as usize);
 }
}
fn pub_json(p:&Path,v:&serde_json::Value){let b=serde_json::to_vec(v).unwrap();let mut f=fs::OpenOptions::new().write(true).create_new(true).open(p).unwrap();f.write_all(&b).unwrap();f.sync_all().unwrap();drop(f);assert_eq!(fs::read(p).unwrap(),b);}
fn unwrap_bound_payload(bytes:Vec<u8>)->std::io::Result<Vec<u8>> {
 let v:serde_json::Value=serde_json::from_slice(&bytes)?;
 assert_eq!(v["recipient_pid"],std::process::id());
 let mut t:[FT;4]=std::array::from_fn(|_|FT{lo:0,hi:0});
 unsafe{assert_ne!(GetProcessTimes(GetCurrentProcess(),&mut t[0],&mut t[1],&mut t[2],&mut t[3]),0)};
 assert_eq!(v["creation_filetime"].as_u64(),Some(((t[0].hi as u64)<<32)|t[0].lo as u64));
 assert_eq!(v["parent_pid"].as_u64(),Some(num("OWNER_PID")));
 assert_eq!(v["parent_filetime"].as_u64(),Some(num("OWNER_FILETIME")));
 assert_eq!(v["generation"],std::env::var("GENERATION").unwrap());
 assert_eq!(v["token"],std::env::var("PSHOT_HANDOFF_RUN_TOKEN").unwrap());
 assert_eq!(v["candidate_sha256"],sha(&fs::read(std::env::current_exe()?)?));
 assert_eq!(v["source"],serde_json::to_value(admission::fixture_sources()?)?);
 owner(num("OWNER_HANDLE") as H,num("OWNER_PID") as u32,num("OWNER_FILETIME"));
 serde_json::to_vec(&v["payload"]).map_err(std::io::Error::other)
}
fn main(){
 let r=num("PIPE_READ") as H;let parent=num("OWNER_HANDLE") as H;let sentinel=num("FOREIGN_SENTINEL") as H;
 let pid=num("OWNER_PID") as u32;let born=num("OWNER_FILETIME");
 // Negative check before any local opens could reuse the absent foreign value.
 unsafe{let mut f=0;assert_eq!(GetHandleInformation(sentinel,&mut f),0);assert_eq!(GetLastError(),6);
 assert_ne!(GetHandleInformation(r,&mut f),0);assert_eq!(f&1,1);assert_eq!(GetFileType(r),3);
 assert_ne!(GetHandleInformation(parent,&mut f),0);assert_eq!(f&1,1);}
 owner(parent,pid,born);
 let token=std::env::var("PSHOT_HANDOFF_RUN_TOKEN").unwrap();
 assert!(token.starts_with("v2-handoff-") && token.bytes().all(|b|b.is_ascii_lowercase()||b.is_ascii_digit()||b==b'-'));
 let root=Path::new(env!("CARGO_MANIFEST_DIR")).ancestors().nth(3).unwrap();
 let run=root.join("app/tests/out").join(&token);assert!(run.is_dir());
 let g=std::env::var("GENERATION").unwrap();assert!(matches!(g.as_str(),"W"|"S"|"R"|"A"|"B"));
 let trace=run.join(&g);assert!(trace.is_dir());
 let mut extra=serde_json::json!({});
 if matches!(g.as_str(),"A"|"B") {
  fs::create_dir(trace.join("webview-data")).unwrap();fs::create_dir(trace.join("diagnostic")).unwrap();
  let session=format!("{}\n{}\n",std::process::id(),trace.display());
  let mut f=fs::OpenOptions::new().create_new(true).write(true).open(trace.join("diagnostic/session.witness")).unwrap();f.write_all(session.as_bytes()).unwrap();f.sync_all().unwrap();drop(f);
  let admitted=admission::prepare(Some(&trace),Some(&trace.join("webview-data")),Some((r as usize).to_string().into())).unwrap().unwrap();
  assert_eq!(admitted,run.join("shared-history/history-v1"));
  extra["binding"]=admission::witness_binding().unwrap();
 } else {
  let bytes=admission::fixture_read_pipe((r as usize).to_string().into()).unwrap();
  let v:serde_json::Value=serde_json::from_slice(&bytes).unwrap();
  assert_eq!(v["recipient_pid"],std::process::id());
  assert_eq!(v["creation_filetime"].as_u64().unwrap(),{
   let mut t:[FT;4]=std::array::from_fn(|_|FT{lo:0,hi:0});unsafe{assert_ne!(GetProcessTimes(GetCurrentProcess(),&mut t[0],&mut t[1],&mut t[2],&mut t[3]),0)};((t[0].hi as u64)<<32)|t[0].lo as u64 });
  assert_eq!(v["parent_pid"],pid);assert_eq!(v["parent_filetime"].as_u64(),Some(born));assert_eq!(v["generation"],g);assert_eq!(v["token"],token);
  assert_eq!(v["candidate_sha256"],sha(&fs::read(std::env::current_exe().unwrap()).unwrap()));
  assert_eq!(v["source"],serde_json::to_value(admission::fixture_sources().unwrap()).unwrap());
  extra["payload_sha256"]=sha(&bytes).into();extra["payload_count"]=bytes.len().into();extra["eof"]=true.into();
 }
 owner(parent,pid,born);
 if g=="S" {
  let input=root.join("app/tests/out/v2-history-handoff-input-prepared");let png=fs::read(input.join("synthetic.png")).unwrap();
  image::load_from_memory_with_format(&png,image::ImageFormat::Png).unwrap();project::check(&input.join("synthetic.pshot"));
  let now=std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_millis() as i64;
  let dates=[now-2*history_policy::RETENTION_MILLIS,now,now+history_policy::RETENTION_MILLIS];
  let s=history_store::Store::create_new(&run.join("shared-history/history-v1")).unwrap();
  let ids:Vec<String>=dates.iter().map(|t|s.add(*t,"area",&png,&png).unwrap()).collect();
  let (p,volume,index)=s.diagnostic_root().unwrap();let store_id=s.list(1).unwrap()[0].store_id.clone();
  let p=p.strip_prefix(r"\\?\").unwrap_or(&p).to_owned();drop(s);
  extra["seed"]=serde_json::json!({"ids":ids,"dates":dates,"root":{"path":p,"volume":volume,"index":index,"store_id":store_id},"png_sha256":sha(&png),"source":admission::fixture_sources().unwrap()});
 }
 if matches!(g.as_str(),"R"|"A"|"B") {
  let seed:serde_json::Value=serde_json::from_slice(&fs::read(run.join("S/witness.json")).unwrap()).unwrap();let seed=&seed["extra"]["seed"];
  let s=history_store::Store::open(&run.join("shared-history/history-v1")).unwrap();let (_,volume,index)=s.diagnostic_root().unwrap();
  assert_eq!(seed["root"]["volume"],volume);assert_eq!(seed["root"]["index"],index);assert_eq!(s.list(10).unwrap().len(),3);
  for (i,id) in seed["ids"].as_array().unwrap().iter().enumerate(){let e=s.read(id.as_str().unwrap()).unwrap();assert_eq!(e.record.captured_at,seed["dates"][i].as_i64().unwrap());assert_eq!(e.record.store_id,seed["root"]["store_id"]);for png in [&e.original,&e.thumbnail]{assert_eq!(sha(png),seed["png_sha256"]);image::load_from_memory_with_format(png,image::ImageFormat::Png).unwrap();}}
  project::check(&root.join("app/tests/out/v2-history-handoff-input-prepared/synthetic.pshot"));drop(s);
  extra["independent_store_readback"]=true.into();extra["png_decoded"]=true.into();extra["project_validated"]=true.into();
 }
 owner(parent,pid,born);unsafe{assert_ne!(CloseHandle(parent),0);}
 pub_json(&trace.join("witness.json"),&serde_json::json!({"generation":g,"pid":std::process::id(),"parent_pid":pid,"parent_filetime":born,"allowed_read_pipe":true,"foreign_sentinel_absent":true,"parent_live_before_after":true,"extra":extra}));
}
