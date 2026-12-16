use crate::{
    history_store::*,
    tests::{fixture, png},
};
use std::{fs, io};
pub(crate) fn seeded(label: &str) -> (std::path::PathBuf, Store, String) {
    let parent = fixture(label);
    // This suite must never exercise deletion outside its newly allocated run.
    let run = std::path::PathBuf::from(
        std::env::var_os("V2_PURGE_FIXTURES").expect("purge runner required"),
    );
    assert!(parent.starts_with(&run));
    let run_text = run.to_string_lossy().replace('\\', "/");
    assert!(
        run_text.contains("/out/v2-history-purge/fixtures/")
            || run_text.contains("/out/v2-history-crash/fixtures/")
    );
    let root = parent.join("store");
    let store = Store::create_new(&root).unwrap();
    let image = png();
    let id = store.add(0, "area", &image, &image).unwrap();
    fs::write(
        parent.join("witness.pshot"),
        b"SYNTH immutable project witness",
    )
    .unwrap();
    fs::write(parent.join("witness-external.png"), &image).unwrap();
    let mut before = std::collections::BTreeMap::new();
    for relative in [
        format!("store/entries/{id}"),
        format!("store/staging/{id}/original.png"),
        format!("store/staging/{id}/thumbnail.png"),
        format!("store/staging/{id}/record.json"),
        "witness.pshot".into(),
        "witness-external.png".into(),
    ] {
        before.insert(relative.clone(), fs::read(parent.join(relative)).unwrap());
    }
    fs::write(
        parent.join("seed-before.json"),
        serde_json::to_vec(&before).unwrap(),
    )
    .unwrap();
    (root, store, id)
}
#[test]
fn partial_erasure_is_hidden_reopenable_and_resumes_at_every_checkpoint() {
    for stop in [
        "before_tombstone",
        "tombstone",
        "original.png",
        "record.json",
        "thumbnail.png",
        "directory",
        "before_marker",
    ] {
        let (root, store, id) = seeded(stop);
        let image = png();
        let keep = store.add(1, "area", &image, &image).unwrap();
        let page = store.list_page(1, None).unwrap();
        let result = store.delete_with_checkpoint(&id, |stage| {
            if stage == stop {
                Err(io::Error::other("injected"))
            } else {
                Ok(())
            }
        });
        if stop == "before_tombstone" {
            assert!(result.is_err());
            assert!(store.read(&id).is_ok());
        } else {
            assert_eq!(result.unwrap(), DeleteOutcome::Deferred, "{stop}");
            assert_eq!(store.read(&id).unwrap_err().kind(), io::ErrorKind::NotFound);
            assert_eq!(store.list(10).unwrap().len(), 1);
            assert_eq!(fs::read(root.join("entries").join(&id)).unwrap(), [0]);
            if let Some(cursor) = page.next {
                assert!(store.list_page(1, Some(cursor)).is_ok());
            }
        }
        drop(store);
        let reopened = Store::open(&root).unwrap();
        assert_eq!(
            reopened.delete(&id).unwrap(),
            DeleteOutcome::Erased,
            "{stop}"
        );
        assert!(reopened.read(&keep).is_ok());
        assert!(!root.join("staging").join(&id).exists());
    }
}
#[test]
fn bounded_purge_keeps_exact_future_invalid_and_uses_one_injected_now() {
    use crate::history_policy::{TimestampInput, RETENTION_MILLIS};
    let (root, store, expired) = seeded("purge-policy");
    let image = png();
    let exact = store.add(1, "area", &image, &image).unwrap();
    let future = store
        .add(RETENTION_MILLIS + 2, "area", &image, &image)
        .unwrap();
    let invalid_id = store.add(0, "area", &image, &image).unwrap();
    let record = root.join("staging").join(&invalid_id).join("record.json");
    let mut value: serde_json::Value = serde_json::from_slice(&fs::read(&record).unwrap()).unwrap();
    value["captured_at"] = (-1).into();
    fs::write(&record, serde_json::to_vec(&value).unwrap()).unwrap();
    let now = TimestampInput::UnixMillis((RETENTION_MILLIS + 1) as i128);
    let mut cursor = None;
    let (mut scanned, mut erased, mut kept, mut refused) = (0, 0, 0, 0);
    loop {
        let page = store.purge_expired(now, 1, cursor).unwrap();
        assert_eq!(page.scanned, 1);
        scanned += page.scanned;
        erased += page.erased;
        kept += page.kept;
        refused += page.refused;
        cursor = page.next;
        if cursor.is_none() {
            break;
        }
    }
    assert_eq!((scanned, erased, kept, refused), (4, 1, 2, 1));
    assert!(store.read(&expired).is_err());
    for id in [&exact, &future] {
        assert!(store.read(id).is_ok());
    }
    assert!(record.exists());
    let invalid_now = store
        .purge_expired(TimestampInput::Invalid, 32, None)
        .unwrap();
    assert_eq!(invalid_now.erased, 0);
    assert!(store.purge_expired(now, 0, None).is_err());
    assert!(store.purge_expired(now, 33, None).is_err());
    drop(store);
    assert!(Store::open(&root).unwrap().read(&exact).is_ok());
}
#[test]
fn unexpected_leaf_inserted_at_last_precommit_checkpoint_preserves_all_payloads() {
    let (root, store, id) = seeded("last-check-race");
    let transaction = root.join("staging").join(&id);
    let original = fs::read(transaction.join("original.png")).unwrap();
    assert!(store
        .delete_with_checkpoint(&id, |step| {
            if step == "before_tombstone" {
                fs::write(transaction.join("user.pshot"), b"SYNTH immutable project")?;
            }
            Ok(())
        })
        .is_err());
    assert_eq!(
        fs::metadata(root.join("entries").join(&id)).unwrap().len(),
        0
    );
    assert_eq!(
        fs::read(transaction.join("original.png")).unwrap(),
        original
    );
    assert_eq!(
        fs::read(transaction.join("user.pshot")).unwrap(),
        b"SYNTH immutable project"
    );
}
#[test]
fn tombstone_is_an_eof_state_not_an_assumption_about_extended_byte_contents() {
    let (root, store, id) = seeded("tombstone-eof");
    assert_eq!(
        store
            .delete_with_checkpoint(&id, |at| if at == "tombstone" {
                Err(io::Error::other("stop"))
            } else {
                Ok(())
            })
            .unwrap(),
        DeleteOutcome::Deferred
    );
    fs::write(root.join("entries").join(&id), [0xa5]).unwrap();
    assert_eq!(store.read(&id).unwrap_err().kind(), io::ErrorKind::NotFound);
    assert!(store.list(32).unwrap().is_empty());
    assert_eq!(store.delete(&id).unwrap(), DeleteOutcome::Erased);
}
#[test]
fn unexpected_leaf_after_logical_commit_defers_before_any_payload_erasure() {
    let (root, store, id) = seeded("post-tombstone-unknown");
    let transaction = root.join("staging").join(&id);
    let before = fs::read(transaction.join("original.png")).unwrap();
    assert_eq!(
        store
            .delete_with_checkpoint(&id, |at| {
                if at == "tombstone" {
                    fs::write(transaction.join("user.pshot"), b"SYNTH preserve project")?;
                }
                Ok(())
            })
            .unwrap(),
        DeleteOutcome::Deferred
    );
    assert_eq!(fs::read(transaction.join("original.png")).unwrap(), before);
    assert!(store.list(32).unwrap().is_empty());
    assert_eq!(store.delete(&id).unwrap(), DeleteOutcome::Deferred);
    assert_eq!(
        fs::read(transaction.join("user.pshot")).unwrap(),
        b"SYNTH preserve project"
    );
}
#[test]
fn delete_opaque_id_reclaims_only_its_transaction_and_is_idempotent() {
    let (root, store, id) = seeded("delete");
    let image = png();
    let keep = store.add(1, "area", &image, &image).unwrap();
    for bad in [
        "../outside.png",
        "external.pshot",
        "C:\\outside",
        "A0000000000000000000000000000000",
    ] {
        assert!(store.delete(bad).is_err());
    }
    assert_eq!(store.delete(&id).unwrap(), DeleteOutcome::Erased);
    assert!(!root.join("staging").join(&id).exists());
    assert!(!root.join("entries").join(&id).exists());
    assert_eq!(store.delete(&id).unwrap(), DeleteOutcome::Absent);
    assert!(store.read(&id).is_err());
    assert_eq!(store.list(10).unwrap().len(), 1);
    assert_eq!(store.read(&keep).unwrap().original, image);
    drop(store);
    assert!(Store::open(&root).unwrap().read(&keep).is_ok());
}
