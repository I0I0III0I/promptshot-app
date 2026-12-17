use super::*;
fn assigned(st: &PinnedState) -> String {
    let quick = QuickState::default();
    let record = crate::history_store::Record { version: 1, store_id: "SYNTH".into(), entry_id: "SYNTH".into(), captured_at: 1, mode: "area".into(), width: 1, height: 1, thumbnail_width: 1, thumbnail_height: 1, original_bytes: 4, thumbnail_bytes: 4 };
    let monitor = crate::screen::Monitor { index: 0, name: "SYNTH".into(), primary: true, x: -1920, y: 0, w: 1920, h: 1080, scale: 1.0 };
    let id = crate::quick::restore_history_snapshot(&quick, crate::history_store::Entry { record, original: vec![1,2,3,4], thumbnail: vec![1,2,3,4] }, &[monitor], (-1,1)).unwrap();
    st.retain(quick.active_snapshot(id).unwrap())
}
#[test]
fn close_submission_keeps_original_until_destroyed_and_can_retry() {
    let st = PinnedState::default(); let a = assigned(&st); let b = assigned(&st);
    let original = st.original(&a).unwrap();
    let calls = std::cell::Cell::new(0);
    st.request_close(&a, || { calls.set(calls.get()+1); Ok(()) }).unwrap();
    assert!(Arc::ptr_eq(&original, &st.original(&a).unwrap()));
    assert!(st.request_close(&a, || { calls.set(calls.get()+1); Err("SYNTH close refusal".into()) }).is_err());
    assert_eq!(calls.get(), 2);
    assert!(st.original(&b).is_some());
    st.forget(&a); st.forget(&a);
    assert!(st.original(&a).is_none());
    st.request_close(&a, || panic!("destroyed owner")).unwrap();
    assert!(st.original(&b).is_some());
    let c = assigned(&st); assert_ne!(a,c);
}
#[test]
fn refused_close_restores_owner_and_destroy_during_close_is_safe() {
    let st = PinnedState::default(); let a = assigned(&st);
    assert!(st.request_close(&a, || Err("SYNTH refusal".into())).is_err());
    assert!(!st.owners.lock().unwrap().get(&a).unwrap().closing);
    st.request_close(&a, || { st.forget(&a); Ok(()) }).unwrap();
    assert!(st.original(&a).is_none());
}

#[test]
fn read_returns_the_raw_png_bytes_of_its_own_original_only() {
    use tauri::ipc::{InvokeResponseBody, IpcResponse};
    let st = PinnedState::default(); let a = assigned(&st);
    let expected = st.original(&a).unwrap();
    // Axe 7 : octets bruts, plus de data-URL base64 sérialisé en JSON.
    match read_original(&st, &a).unwrap().body().unwrap() {
        InvokeResponseBody::Raw(bytes) => assert_eq!(bytes, *expected),
        InvokeResponseBody::Json(json) => panic!("réponse JSON inattendue : {json}"),
    }
    assert!(read_original(&st, "pinned-999").is_err());
    st.forget(&a);
    assert!(read_original(&st, &a).is_err());
}
