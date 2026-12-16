#[cfg(test)]
mod actual_startup_helpers {
    include!("../v2-history-handoff-integration-harness/extracted_helpers.rs");
    #[test]
    fn no_env_no_handoff_calls_ordinary_once_and_preserves_none() {
        let mut calls=0;
        assert_eq!(select_private_history_root(Ok(None),||{calls+=1;Ok(None)}).unwrap(),None);
        assert_eq!(calls,1);
    }
    #[test]
    fn no_handoff_preserves_ordinary_trace_root_and_errors() {
        let root=std::path::PathBuf::from("C:/SYNTH/trace/history-data/history-v1");
        assert_eq!(select_private_history_root(Ok(None),||Ok(Some(root.clone()))).unwrap(),Some(root));
        assert!(select_private_history_root(Ok(None),||Err("ordinary guard refused".into())).is_err());
    }
    #[test]
    fn invalid_handoff_never_falls_back_and_admitted_handoff_never_reserves_ordinary() {
        assert!(select_private_history_root(Err("unsealed".into()),||panic!("fallback forbidden")).is_err());
        let root=std::path::PathBuf::from("C:/SYNTH/owned/shared-history/history-v1");
        assert_eq!(select_private_history_root(Ok(Some(root.clone())),||panic!("must not reserve ordinary root")).unwrap(),Some(root));
    }
    #[test]
    fn actual_adapter_strips_only_verbatim_drive_namespace() {
        use std::path::PathBuf;
        assert_eq!(private_store_root(PathBuf::from(r"\\?\C:\SYNTH\history-v1")),PathBuf::from(r"C:\SYNTH\history-v1"));
        for p in [r"C:\SYNTH\history-v1",r"\\?\UNC\server\share",r"\\?\relative"] {
            assert_eq!(private_store_root(PathBuf::from(p)),PathBuf::from(p));
        }
    }
}
