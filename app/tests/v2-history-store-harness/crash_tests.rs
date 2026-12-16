use crate::{
    history_store::*,
    tests::{fixture, png},
};
use std::{
    fs::{self, File},
    io::{self, BufRead, Write},
    process::{Command, Stdio},
    sync::mpsc,
    time::Duration,
};

#[test]
fn sync_failure_preserves_payloads_and_reports_logically_hidden_deferred() {
    let parent = fixture("sync-failure");
    let root = parent.join("store");
    let store = Store::create_new(&root).unwrap();
    let image = png();
    let id = store.add(0, "area", &image, &image).unwrap();
    let payload = root.join("staging").join(&id);
    let before: Vec<_> = ["original.png", "record.json", "thumbnail.png"]
        .iter()
        .map(|n| (*n, fs::read(payload.join(n)).unwrap()))
        .collect();
    let witness = parent.join("readonly-witness.pshot");
    fs::write(&witness, b"SYNTH never delete").unwrap();
    let readonly = File::open(&witness).unwrap();
    let mut sync_attempted = false;
    let result = store.delete_with_sync(&id, |commit| {
        sync_attempted = true;
        assert_eq!(commit.metadata()?.len(), 1);
        // Dependency injection at the actual sync call, with a genuine Windows
        // FlushFileBuffers access-denied error, not a successful fake flush.
        let error = readonly.sync_all().unwrap_err();
        assert_eq!(error.raw_os_error(), Some(5));
        Err(error)
    });
    assert_eq!(
        result.unwrap(),
        DeleteOutcome::Deferred,
        "sync failure must never authorize physical disposal"
    );
    assert!(sync_attempted);
    for (name, bytes) in &before {
        assert_eq!(&fs::read(payload.join(name)).unwrap(), bytes);
    }
    assert_eq!(
        fs::metadata(root.join("entries").join(&id)).unwrap().len(),
        1
    );
    assert_eq!(store.read(&id).unwrap_err().kind(), io::ErrorKind::NotFound);
    assert!(store.list(32).unwrap().is_empty());
    // A resumed tombstone must pass the same sync gate, not bypass it.
    assert_eq!(
        store
            .delete_with_sync(&id, |_| readonly.sync_all())
            .unwrap(),
        DeleteOutcome::Deferred
    );
    for (name, bytes) in &before {
        assert_eq!(&fs::read(payload.join(name)).unwrap(), bytes);
    }
    drop(store);
    let reopened = Store::open(&root).unwrap();
    assert_eq!(reopened.delete(&id).unwrap(), DeleteOutcome::Erased);
    assert_eq!(fs::read(witness).unwrap(), b"SYNTH never delete");
}

#[test]
#[ignore = "owned child only; invoked by bounded campaign parent"]
fn crash_child() {
    let root = std::path::PathBuf::from(std::env::var_os("V2_CRASH_ROOT").unwrap());
    let allowed = std::path::PathBuf::from(std::env::var_os("V2_PURGE_FIXTURES").unwrap());
    assert!(root.starts_with(&allowed));
    assert!(allowed
        .to_string_lossy()
        .replace('\\', "/")
        .contains("/v2-history-crash/fixtures/"));
    let id = std::env::var("V2_CRASH_ID").unwrap();
    let stop = std::env::var("V2_CRASH_STAGE").unwrap();
    let store = Store::open(&root).unwrap();
    store
        .delete_with_checkpoint(&id, |stage| {
            if stage == stop {
                println!("CRASH_READY {} {}", std::process::id(), stage);
                io::stdout().flush().unwrap();
                loop {
                    std::thread::park();
                }
            }
            Ok(())
        })
        .unwrap();
    panic!("checkpoint not reached");
}

#[test]
fn real_process_termination_reopens_and_resumes_without_resurrection() {
    let mut outcomes = Vec::new();
    for (stage, remaining) in [
        ("before_tombstone", 3),
        ("tombstone", 3),
        ("original.png", 2),
        ("record.json", 1),
        ("before_marker", 0),
    ] {
        let parent = fixture(&format!("crash-{stage}"));
        let root = parent.join("store");
        let store = Store::create_new(&root).unwrap();
        let image = png();
        let id = store.add(0, "area", &image, &image).unwrap();
        let keep = store.add(1, "area", &image, &image).unwrap();
        let witness = parent.join("external.pshot");
        fs::write(&witness, b"SYNTH external immutable witness").unwrap();
        let before: std::collections::BTreeMap<_, _> =
            ["original.png", "record.json", "thumbnail.png"]
                .into_iter()
                .map(|name| {
                    (
                        name,
                        fs::read(root.join("staging").join(&id).join(name)).unwrap(),
                    )
                })
                .collect();
        fs::write(
            parent.join("seed-before.json"),
            serde_json::to_vec(&before).unwrap(),
        )
        .unwrap();
        drop(store);
        let mut child = Command::new(std::env::current_exe().unwrap())
            .args([
                "--ignored",
                "--exact",
                "crash_tests::crash_child",
                "--nocapture",
            ])
            .env("V2_CRASH_ROOT", &root)
            .env("V2_CRASH_ID", &id)
            .env("V2_CRASH_STAGE", stage)
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .unwrap();
        let pid = child.id();
        let stdout = child.stdout.take().unwrap();
        let (tx, rx) = mpsc::channel();
        let reader = std::thread::spawn(move || {
            let mut lines = Vec::new();
            for line in io::BufReader::new(stdout).lines() {
                let line = line.unwrap();
                if let Some(offset) = line.find("CRASH_READY ") {
                    let _ = tx.send(line[offset..].to_owned());
                }
                lines.push(line);
            }
            lines
        });
        let ready = rx.recv_timeout(Duration::from_secs(30));
        // Only this owned Child HANDLE is terminated. No image-wide/PID lookup.
        child.kill().unwrap();
        let status = child.wait().unwrap();
        let lines = reader.join().unwrap();
        let ready = ready.expect("owned child did not reach gate within 30s; killed/joined");
        assert_eq!(ready, format!("CRASH_READY {pid} {stage}"));
        assert!(
            !status.success(),
            "must be actual abnormal process termination"
        );
        let marker_len = fs::metadata(root.join("entries").join(&id)).unwrap().len();
        assert_eq!(marker_len, if stage == "before_tombstone" { 0 } else { 1 });
        let payload = root.join("staging").join(&id);
        let names: Vec<_> = if payload.exists() {
            fs::read_dir(&payload)
                .unwrap()
                .map(|p| p.unwrap().file_name())
                .collect()
        } else {
            Vec::new()
        };
        assert_eq!(names.len(), remaining);
        let reopened = Store::open(&root).unwrap();
        if stage == "before_tombstone" {
            assert_eq!(reopened.read(&id).unwrap().original, image);
            assert_eq!(reopened.list(32).unwrap().len(), 2);
            for (name, bytes) in &before {
                assert_eq!(&fs::read(payload.join(name)).unwrap(), bytes);
            }
        } else {
            assert_eq!(
                reopened.read(&id).unwrap_err().kind(),
                io::ErrorKind::NotFound
            );
            assert_eq!(reopened.list(32).unwrap().len(), 1);
        }
        assert_eq!(reopened.read(&keep).unwrap().original, image);
        assert_eq!(reopened.delete(&id).unwrap(), DeleteOutcome::Erased);
        assert_eq!(reopened.delete(&id).unwrap(), DeleteOutcome::Absent);
        assert!(!payload.exists());
        assert!(!root.join("entries").join(&id).exists());
        drop(reopened);
        let again = Store::open(&root).unwrap();
        assert!(again.read(&id).is_err());
        assert_eq!(again.list(32).unwrap().len(), 1);
        assert_eq!(again.read(&keep).unwrap().original, image);
        assert_eq!(
            fs::read(&witness).unwrap(),
            b"SYNTH external immutable witness"
        );
        outcomes.push(serde_json::json!({"stage":stage,"pid":pid,"abnormal_exit":status.code(),"ready":ready,"stdout":lines,"marker_len_after_kill":marker_len,"remaining_leaves_after_kill":remaining,"root":root,"entry_id":id,"kept_id":keep,"reopened_hidden":stage!="before_tombstone","resumed_erased":true,"witness_intact":true}));
    }
    let run = std::path::PathBuf::from(std::env::var_os("V2_PURGE_FIXTURES").unwrap());
    fs::write(
        run.join("crash-outcomes.json"),
        serde_json::to_vec_pretty(&outcomes).unwrap(),
    )
    .unwrap();
}
