use crate::{
    history_store::*,
    tests::{fixture, png},
};
use std::{fs, io};

#[test]
fn capacity_admission_includes_orphans_before_creating_any_object() {
    let parent = fixture("capacity-admission");
    let root = parent.join("store");
    let store = Store::create_new(&root).unwrap();
    let image = png();
    // Numeric bound deliberately independent of the implementation constant.
    for _ in 0..512 {
        assert!(store
            .add_with_checkpoint(1, "area", &image, &image, |step| {
                if step == "before_publish" {
                    Err(io::Error::other("SYNTH orphan"))
                } else {
                    Ok(())
                }
            })
            .unwrap_err()
            .to_string()
            .contains("SYNTH orphan"));
    }
    for _ in 0..2 {
        let error = store.add(1, "area", &image, &image).unwrap_err();
        assert_eq!(error.kind(), io::ErrorKind::StorageFull);
        assert_eq!(fs::read_dir(root.join("staging")).unwrap().count(), 512);
    }
    drop(store);
    let reopened = Store::open(&root).unwrap();
    assert!(reopened.list(1).unwrap().is_empty());
    assert_eq!(
        reopened.add(1, "area", &image, &image).unwrap_err().kind(),
        io::ErrorKind::StorageFull
    );
}

#[test]
fn capacity_pages_are_stable_bounded_and_do_not_hide_corruption() {
    let parent = fixture("capacity-pages");
    let root = parent.join("store");
    let store = Store::create_new(&root).unwrap();
    let image = png();
    let mut expected = Vec::new();
    for i in 0..129 {
        expected.push(store.add(i, "area", &image, &image).unwrap());
    }
    expected.sort();
    assert!(store.list_page(0, None).is_err());
    assert!(store.list_page(MAX_LIST + 1, None).is_err());
    let mut page = store.list_page(7, None).unwrap();
    let mut actual: Vec<_> = page.records.iter().map(|r| r.entry_id.clone()).collect();
    let later = store.add(999, "area", &image, &image).unwrap();
    while let Some(cursor) = page.next {
        page = store.list_page(7, Some(cursor)).unwrap();
        assert!(page.records.len() <= 7);
        actual.extend(page.records.iter().map(|r| r.entry_id.clone()));
    }
    assert_eq!(actual, expected);
    assert!(!actual.contains(&later));
    // Lock a late payload: earlier page must not decode it, but no skipping
    // is permitted when that page is reached. Legacy list audits all records.
    let mut all = expected;
    all.push(later);
    all.sort();
    let last = all.last().unwrap();
    use std::os::windows::fs::OpenOptionsExt;
    let _lock = fs::OpenOptions::new()
        .read(true)
        .share_mode(0)
        .open(root.join("staging").join(last).join("original.png"))
        .unwrap();
    let mut page = store.list_page(7, None).unwrap();
    let mut hit_error = false;
    while let Some(cursor) = page.next {
        match store.list_page(7, Some(cursor)) {
            Ok(next) => page = next,
            Err(_) => {
                hit_error = true;
                break;
            }
        }
    }
    assert!(hit_error);
    assert!(store.list(1).is_err());
    let foreign = Store::create_new(&parent.join("other-store")).unwrap();
    let cursor = store.list_page(1, None).unwrap().next;
    assert!(foreign.list_page(1, cursor).is_err());
    drop(_lock);
    fs::write(root.join("staging").join(last).join("record.json"), b"{").unwrap();
    let mut page = store.list_page(32, None).unwrap();
    let mut hit_corruption = false;
    while let Some(cursor) = page.next {
        match store.list_page(32, Some(cursor)) {
            Ok(next) => page = next,
            Err(error) => {
                assert_eq!(error.kind(), io::ErrorKind::UnexpectedEof);
                hit_corruption = true;
                break;
            }
        }
    }
    assert!(hit_corruption, "late malformed JSON must not disappear");
}

#[test]
fn capacity_full_512_commits_reopen_paginate_and_refuse_without_mutation() {
    let parent = fixture("capacity-full-commits");
    let root = parent.join("store");
    let store = Store::create_new(&root).unwrap();
    let image = png();
    let mut expected = Vec::new();
    for i in 0..512 {
        expected.push(store.add(i, "area", &image, &image).unwrap());
    }
    expected.sort();
    assert_eq!(
        store.add(1, "area", &image, &image).unwrap_err().kind(),
        io::ErrorKind::StorageFull
    );
    assert_eq!(fs::read_dir(root.join("staging")).unwrap().count(), 512);
    drop(store);
    let store = Store::open(&root).unwrap();
    let mut page = store.list_page(32, None).unwrap();
    let mut actual: Vec<_> = page.records.iter().map(|r| r.entry_id.clone()).collect();
    while let Some(cursor) = page.next {
        page = store.list_page(32, Some(cursor)).unwrap();
        actual.extend(page.records.iter().map(|r| r.entry_id.clone()));
    }
    assert_eq!(actual, expected);
    assert_eq!(store.list(1).unwrap().len(), 1);
    assert_eq!(
        store.add(1, "area", &image, &image).unwrap_err().kind(),
        io::ErrorKind::StorageFull
    );
}

#[test]
fn capacity_129_successful_commits_remain_listable() {
    let parent = fixture("capacity129");
    fs::write(parent.join("external.pshot"), b"SYNTH capacity witness").unwrap();
    let store = Store::create_new(&parent.join("store")).unwrap();
    let image = png();
    for i in 0..129 {
        store.add(i, "area", &image, &image).unwrap();
    }
    assert_eq!(store.list(1).unwrap().len(), 1);
    assert_eq!(
        fs::read(parent.join("external.pshot")).unwrap(),
        b"SYNTH capacity witness"
    );
}

#[test]
fn capacity_206_commits_and_96_orphans_reopen() {
    let parent = fixture("capacity206-orphans");
    let root = parent.join("store");
    fs::write(parent.join("export.png"), png()).unwrap();
    let store = Store::create_new(&root).unwrap();
    let image = png();
    let mut ids = Vec::new();
    for i in 0..206 {
        ids.push(store.add(i, "area", &image, &image).unwrap());
    }
    for _ in 0..96 {
        assert!(store
            .add_with_checkpoint(1, "area", &image, &image, |step| {
                if step == "before_publish" {
                    Err(io::Error::other("SYNTH orphan"))
                } else {
                    Ok(())
                }
            })
            .unwrap_err()
            .to_string()
            .contains("SYNTH orphan"));
    }
    drop(store);
    let reopened = Store::open(&root).unwrap();
    for id in ids {
        assert_eq!(reopened.read(&id).unwrap().original, image);
    }
    assert_eq!(reopened.list(32).unwrap().len(), 32);
    assert_eq!(fs::read_dir(root.join("staging")).unwrap().count(), 302);
    assert_eq!(fs::read(parent.join("export.png")).unwrap(), image);
}
