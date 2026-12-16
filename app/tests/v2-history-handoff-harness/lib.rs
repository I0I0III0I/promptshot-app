#![allow(dead_code, unused_imports)]
include!("../v2-history-handoff-integration-harness/helper_tests.rs");
#[cfg(test)]
#[path = "../v2-history-handoff-integration-harness/offline.rs"]
mod handoff;
#[cfg(test)]
mod test_history_handoff {
    use crate::handoff as offline;
    include!("../v2-history-handoff-integration-harness/extracted_core_v2.rs");
    include!("../v2-history-handoff-integration-harness/core_tests.rs");
}
#[cfg(test)]
#[path = "../../src-tauri/src/history_witness.rs"]
mod history_witness;
#[path = "../../src-tauri/src/history_policy.rs"]
mod history_policy;
#[path = "../../src-tauri/src/history_store.rs"]
mod history_store;
#[cfg(test)]
#[path = "../../src-tauri/src/history_runtime.rs"]
mod history_runtime;
#[cfg(test)]
mod owner_process;
#[cfg(test)]
#[path = "../out/v2-history-final-preflight/offline-1793716642692451400/native_project_admission.rs"]
mod project_admission;
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    #[ignore = "Only launched suspended inside the owning Job"]
    fn owned_child() {
        use std::{fs, io::Write};
        let token = std::env::var("PSHOT_HANDOFF_RUN_TOKEN").unwrap();
        assert!(
            token.starts_with("v2-handoff-")
                && token
                    .bytes()
                    .all(|c| c.is_ascii_digit() || c.is_ascii_lowercase() || c == b'-')
        );
        let g = std::env::var("PSHOT_HANDOFF_GENERATION").unwrap();
        assert!(matches!(g.as_str(), "S" | "A" | "B"));
        let run = handoff::source().join("app/tests/out").join(token);
        handoff::confined(&run, &handoff::source().join("app/tests/out")).unwrap();
        if g == "S" {
            handoff::seed_child(&run).unwrap();
            return;
        }
        let seed: serde_json::Value =
            serde_json::from_slice(&fs::read(run.join("seed-manifest/receipt.json")).unwrap())
                .unwrap();
        let admitted: std::collections::BTreeMap<String, String> =
            serde_json::from_value(seed["source"].clone()).unwrap();
        assert_eq!(admitted, handoff::sources().unwrap());
        assert!(run.join(&g).join("consumed").is_file());
        let store = history_store::Store::open(&run.join("shared-history/history-v1")).unwrap();
        let (path, volume, index) = store.diagnostic_root().unwrap();
        assert_eq!(volume as u64, seed["root"]["volume"].as_u64().unwrap());
        assert_eq!(index, seed["root"]["index"].as_u64().unwrap());
        assert_eq!(store.list(10).unwrap().len(), 3);
        for (offset, id) in seed["ids"].as_array().unwrap().iter().enumerate() {
            let entry = store.read(id.as_str().unwrap()).unwrap();
            assert_eq!(handoff::hash(&entry.original), seed["png_sha256"]);
            assert_eq!(handoff::hash(&entry.thumbnail), seed["png_sha256"]);
            assert_eq!(
                entry.record.captured_at,
                seed["dates"][offset].as_i64().unwrap()
            );
            assert_eq!(entry.record.entry_id, id.as_str().unwrap());
            assert_eq!(
                entry.record.store_id,
                seed["root"]["store_id"].as_str().unwrap()
            );
        }
        let leaf = run.join(&g).join("child-witness");
        fs::create_dir(&leaf).unwrap();
        let bytes=serde_json::to_vec(&serde_json::json!({"pid":std::process::id(),"root_path":path,"volume":volume,"index":index,"generation":g,"udf_plan_only":run.join(&g).join("webview-data"),"not_effective_webview_udf":true})).unwrap();
        let dst = leaf.join("receipt.json");
        let mut f = fs::OpenOptions::new()
            .create_new(true)
            .write(true)
            .open(&dst)
            .unwrap();
        f.write_all(&bytes).unwrap();
        f.sync_all().unwrap();
        drop(f);
        assert_eq!(fs::read(dst).unwrap(), bytes);
        drop(store);
    }

    #[test]
    fn seed_then_two_fresh_profiles_reopen_same_owned_store() {
        let mut c = handoff::Campaign::reserve().unwrap();
        let seed = c.seed().unwrap();
        assert_eq!(seed.ids.len(), 3);
        let manifest: serde_json::Value = serde_json::from_slice(
            &std::fs::read(c.run.join("seed-manifest/receipt.json")).unwrap(),
        )
        .unwrap();
        assert_eq!(
            manifest["seeder_exit"]["original_handle_wait"], true,
            "seeder original HANDLE must be signaled before A"
        );
        assert_eq!(manifest["seeder_exit"]["job_active"], 0);
        let a = c.issue("A").unwrap();
        let store = c.admit("A", &a).unwrap();
        assert_eq!(store.list(10).unwrap().len(), 3);
        drop(store);
        c.complete("A").unwrap();
        let b = c.issue("B").unwrap();
        let store = c.admit("B", &b).unwrap();
        for id in &seed.ids {
            assert_eq!(store.read(id).unwrap().original, seed.png);
        }
        drop(store);
        assert!(
            c.admit("B", &b).is_err(),
            "replay after all Store handles close"
        );
        c.complete("B").unwrap();
        c.report().unwrap();
    }
}
