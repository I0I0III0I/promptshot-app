use crate::{
    history_store::*,
    tests::{fixture, png},
};
use std::{fs, io, os::windows::fs::OpenOptionsExt, path::Path};

fn seeded(label: &str) -> (std::path::PathBuf, Store, String) {
    let parent = fixture(label);
    let root = parent.join("store");
    let store = Store::create_new(&root).unwrap();
    let image = png();
    let id = store.add(123, "area", &image, &image).unwrap();
    (root, store, id)
}
fn change_record(root: &Path, id: &str, change: impl FnOnce(&mut serde_json::Value)) {
    let file = root.join("staging").join(id).join("record.json");
    let original = fs::read(&file).unwrap();
    fs::write(root.parent().unwrap().join("record-before.json"), &original).unwrap();
    let mut value = serde_json::from_slice(&original).unwrap();
    change(&mut value);
    fs::write(file, serde_json::to_vec(&value).unwrap()).unwrap();
}
fn junction(link: &Path, target: &Path) {
    let output = std::process::Command::new("cmd.exe")
        .args(["/d", "/c", "mklink", "/J"])
        .arg(link.to_str().unwrap().replace('/', "\\"))
        .arg(target.to_str().unwrap().replace('/', "\\"))
        .output()
        .unwrap();
    assert!(
        output.status.success(),
        "junction fixture failed: {:?}",
        output
    );
    assert!(fs::symlink_metadata(link).unwrap().file_type().is_symlink());
}

#[test]
fn records_are_strict_bounded_and_store_bound() {
    let cases = [
        "version",
        "store",
        "id",
        "negative",
        "fraction",
        "string",
        "unknown-path",
        "dimensions",
        "length",
        "mode",
    ];
    for case in cases {
        let (root, store, id) = seeded(case);
        change_record(&root, &id, |value| match case {
            "version" => value["version"] = 2.into(),
            "store" => value["store_id"] = "0".repeat(32).into(),
            "id" => value["entry_id"] = "1".repeat(32).into(),
            "negative" => value["captured_at"] = (-1).into(),
            "fraction" => value["captured_at"] = serde_json::json!(1.5),
            "string" => value["captured_at"] = "123".into(),
            "unknown-path" => {
                value["external_path"] = root
                    .parent()
                    .unwrap()
                    .join("sentinel.pshot")
                    .display()
                    .to_string()
                    .into()
            }
            "dimensions" => value["width"] = 2.into(),
            "length" => value["original_bytes"] = 0.into(),
            "mode" => value["mode"] = "../project".into(),
            _ => unreachable!(),
        });
        assert!(store.read(&id).is_err(), "{case}");
        assert!(store.list(1).is_err(), "{case}");
    }
    for (label, bytes) in [
        ("bad-json", b"{".to_vec()),
        ("oversize-json", vec![b' '; MAX_RECORD_BYTES + 1]),
    ] {
        let (root, store, id) = seeded(label);
        fs::write(root.join("staging").join(&id).join("record.json"), bytes).unwrap();
        assert!(store.read(&id).is_err());
    }
}
#[test]
fn store_marker_corruption_versions_and_unknown_entries_fail_closed() {
    for case in ["missing", "bad-json", "version", "unknown-root"] {
        let parent = fixture(case);
        let root = parent.join("store");
        drop(Store::create_new(&root).unwrap());
        let marker = root.join("store.json");
        match case {
            "missing" => fs::rename(&marker, parent.join("preserved-store.json")).unwrap(),
            "bad-json" => fs::write(&marker, b"{").unwrap(),
            "version" => fs::write(
                &marker,
                br#"{"version":2,"store_id":"00000000000000000000000000000000"}"#,
            )
            .unwrap(),
            "unknown-root" => fs::write(root.join("user.PSHOT"), b"SYNTH preserve").unwrap(),
            _ => unreachable!(),
        }
        assert!(Store::open(&root).is_err(), "{case}");
    }
}
#[test]
fn unexpected_entry_files_and_subdirectories_are_preserved() {
    for name in ["user.pshot", "user.PSHOT", "unknown.bin", "subdirectory"] {
        let (root, store, id) = seeded("unexpected");
        let target = root.join("staging").join(&id).join(name);
        if name == "subdirectory" {
            fs::create_dir(&target).unwrap();
        } else {
            fs::write(&target, b"SYNTH preserve").unwrap();
        }
        assert!(store.read(&id).is_err());
        assert!(store.list(1).is_err());
        assert!(target.exists());
    }
}
#[test]
fn invalid_ids_never_become_paths_and_external_sentinels_survive() {
    let (root, store, _) = seeded("sentinels");
    let external = root.parent().unwrap().join("outside");
    fs::create_dir(&external).unwrap();
    let project = external.join("sentinel.pshot");
    let export = external.join("export.png");
    fs::write(&project, b"SYNTH .pshot immutable").unwrap();
    fs::write(&export, png()).unwrap();
    let before_project = fs::read(&project).unwrap();
    let before_export = fs::read(&export).unwrap();
    for id in [
        "../outside/sentinel.pshot",
        "..\\outside",
        "C:relative",
        "C:\\external",
        "\\\\host\\share",
        "\\\\?\\C:\\",
        "\\\\.\\",
        ":ads",
        "%2e%2e",
        "a/b",
        "a\\b",
        "CON",
        "",
        ".",
        "..",
        "0000000000000000000000000000000A",
        "00000000000000000000000000000000 ",
        "00000000000000000000000000000000.",
        "\0",
        "é0000000000000000000000000000000",
    ] {
        assert!(store.read(id).is_err(), "{id:?}");
    }
    assert_eq!(fs::read(&project).unwrap(), before_project);
    assert_eq!(fs::read(&export).unwrap(), before_export);
}
#[test]
fn hardlink_assets_are_rejected_without_modifying_the_external_original() {
    let (root, store, id) = seeded("hardlink");
    drop(store);
    let parent = root.parent().unwrap();
    let sentinel = parent.join("external.pshot");
    let image = png();
    fs::write(&sentinel, &image).unwrap();
    let asset = root.join("staging").join(&id).join("original.png");
    fs::rename(&asset, parent.join("preserved-original.png")).unwrap();
    fs::hard_link(&sentinel, &asset).unwrap();
    let store = Store::open(&root).unwrap();
    let error = store.read(&id).unwrap_err();
    assert!(error.to_string().contains("hard links"), "{error}");
    assert_eq!(fs::read(&sentinel).unwrap(), image);
}
#[test]
fn junctions_at_root_ancestor_and_entry_are_rejected() {
    let parent = fixture("junction");
    let external = parent.join("external");
    fs::create_dir(&external).unwrap();
    fs::write(external.join("sentinel.pshot"), b"SYNTH untouched").unwrap();
    let alias = parent.join("alias");
    junction(&alias, &external);
    assert!(Store::create_new(&alias.join("store")).is_err());
    assert!(!external.join("store").exists());
    assert!(Store::open(&alias).is_err());
    let root = parent.join("store");
    let store = Store::create_new(&root).unwrap();
    let id = "a".repeat(32);
    junction(&root.join("entries").join(&id), &external);
    assert!(store.read(&id).is_err());
    assert!(store.list(1).is_err());
    assert_eq!(
        fs::read(external.join("sentinel.pshot")).unwrap(),
        b"SYNTH untouched"
    );
}
#[test]
fn corrupt_missing_oversized_and_locked_assets_fail_not_empty() {
    for case in ["bad-png", "missing", "oversize", "locked"] {
        let (root, store, id) = seeded(case);
        drop(store);
        let asset = root.join("staging").join(&id).join("original.png");
        let mut lock = None;
        match case {
            "bad-png" => {
                let mut bytes = png();
                bytes[45] ^= 255;
                fs::write(&asset, bytes).unwrap();
            }
            "missing" => fs::rename(
                &asset,
                root.parent().unwrap().join("preserved-original.png"),
            )
            .unwrap(),
            "oversize" => fs::OpenOptions::new()
                .write(true)
                .open(&asset)
                .unwrap()
                .set_len(MAX_ORIGINAL_BYTES as u64 + 1)
                .unwrap(),
            "locked" => {
                lock = Some(
                    fs::OpenOptions::new()
                        .read(true)
                        .share_mode(0)
                        .open(&asset)
                        .unwrap(),
                )
            }
            _ => unreachable!(),
        }
        let store = Store::open(&root).unwrap();
        assert!(store.read(&id).is_err(), "{case}");
        assert!(store.list(1).is_err(), "{case}");
        drop(lock);
    }
}
#[test]
fn limits_reject_invalid_inputs_and_bound_scanning() {
    let parent = fixture("limits");
    let root = parent.join("store");
    let store = Store::create_new(&root).unwrap();
    let image = png();
    assert!(store.list(0).is_err());
    assert!(store.list(MAX_LIST + 1).is_err());
    assert!(store.add(-1, "area", &image, &image).is_err());
    assert!(store.add(1, "ocr", &image, &image).is_err());
    assert!(store.add(1, "area", b"not png", &image).is_err());
    assert!(store
        .add(1, "area", &image, &vec![0; MAX_THUMBNAIL_BYTES + 1])
        .is_err());
    assert_eq!(fs::read_dir(root.join("staging")).unwrap().count(), 0);
    for index in 0..=MAX_SCAN {
        fs::create_dir(root.join("entries").join(format!("{index:032x}"))).unwrap();
    }
    assert!(store
        .list(1)
        .unwrap_err()
        .to_string()
        .contains("scan limit"));
}
#[test]
fn failures_before_publication_preserve_invisible_transactions_and_retry() {
    for step in [
        "created",
        "original",
        "thumbnail",
        "record",
        "before_publish",
    ] {
        let parent = fixture(step);
        let root = parent.join("store");
        let store = Store::create_new(&root).unwrap();
        let image = png();
        let error = store
            .add_with_checkpoint(123, "area", &image, &image, |at| {
                if at == step {
                    Err(io::Error::other("SYNTH injected IO failure"))
                } else {
                    Ok(())
                }
            })
            .unwrap_err();
        assert!(error.to_string().contains("injected"));
        assert!(store.list(1).unwrap().is_empty());
        let staging: Vec<_> = fs::read_dir(root.join("staging"))
            .unwrap()
            .map(|e| e.unwrap().path())
            .collect();
        assert_eq!(staging.len(), 1);
        assert!(store
            .read(staging[0].file_name().unwrap().to_str().unwrap())
            .is_err());
        drop(store);
        let reopened = Store::open(&root).unwrap();
        assert!(reopened.list(1).unwrap().is_empty());
        let retry = reopened.add(123, "area", &image, &image).unwrap();
        assert_eq!(reopened.read(&retry).unwrap().original, image);
        assert!(staging[0].exists());
    }
}
#[test]
fn pinned_directories_refuse_write_handles_needed_for_reparse_mutation() {
    let parent = fixture("deny-reparse-writer");
    let root = parent.join("store");
    let _store = Store::create_new(&root).unwrap();
    for path in [&parent, &root, &root.join("entries"), &root.join("staging")] {
        let writer = fs::OpenOptions::new()
            .access_mode(0x82)
            .share_mode(7)
            .custom_flags(0x02200000)
            .open(path);
        assert!(
            writer.is_err(),
            "reparse writer acquired pinned directory {}",
            path.display()
        );
    }
}
#[test]
fn transaction_handle_blocks_rename_at_every_checkpoint() {
    let parent = fixture("transaction-lock");
    let root = parent.join("store");
    let store = Store::create_new(&root).unwrap();
    let image = png();
    let mut reached = 0;
    store
        .add_with_checkpoint(1, "screen", &image, &image, |_| {
            let txn = fs::read_dir(root.join("staging"))?.next().unwrap()?.path();
            assert!(fs::rename(&txn, parent.join("escaped")).is_err());
            assert!(fs::rename(root.join("staging"), parent.join("escaped-staging")).is_err());
            reached += 1;
            Ok(())
        })
        .unwrap();
    assert_eq!(reached, 5);
    assert_eq!(store.list(1).unwrap().len(), 1);
}
#[test]
fn validated_payloads_remain_write_and_delete_locked_until_commit() {
    let parent = fixture("payload-pin");
    let root = parent.join("store");
    let store = Store::create_new(&root).unwrap();
    let image = png();
    let mut reached = false;
    let id = store
        .add_with_checkpoint(1, "area", &image, &image, |step| {
            if step == "before_publish" {
                let txn = fs::read_dir(root.join("staging"))?.next().unwrap()?.path();
                for name in ["original.png", "thumbnail.png", "record.json"] {
                    let leaf = txn.join(name);
                    assert!(
                        fs::OpenOptions::new().write(true).open(&leaf).is_err(),
                        "validated leaf must remain pinned: {name}"
                    );
                    assert!(fs::rename(&leaf, txn.join("moved-leaf")).is_err());
                }
                reached = true;
            }
            Ok(())
        })
        .unwrap();
    assert!(reached);
    assert_eq!(
        fs::metadata(root.join("entries").join(&id)).unwrap().len(),
        0
    );
    assert!(fs::metadata(root.join("entries").join(&id))
        .unwrap()
        .is_file());
    assert!(root.join("staging").join(&id).join("record.json").exists());
    assert_eq!(store.read(&id).unwrap().original, image);
}
#[test]
fn publication_collision_never_replaces_a_destination() {
    let parent = fixture("publication-collision");
    let root = parent.join("store");
    let store = Store::create_new(&root).unwrap();
    let image = png();
    let mut destination = None;
    assert!(store
        .add_with_checkpoint(1, "screen", &image, &image, |step| {
            if step == "before_publish" {
                let name = fs::read_dir(root.join("staging"))?
                    .next()
                    .unwrap()?
                    .file_name();
                let target = root.join("entries").join(name);
                fs::create_dir(&target)?;
                fs::write(target.join("sentinel.pshot"), b"SYNTH no replace")?;
                destination = Some(target);
            }
            Ok(())
        })
        .is_err());
    assert_eq!(
        fs::read(destination.unwrap().join("sentinel.pshot")).unwrap(),
        b"SYNTH no replace"
    );
    assert_eq!(fs::read_dir(root.join("staging")).unwrap().count(), 1);
}
#[test]
fn parallel_adds_serialize_without_loss_and_lists_are_bounded() {
    let parent = fixture("parallel");
    let store = std::sync::Arc::new(Store::create_new(&parent.join("store")).unwrap());
    let mut threads = Vec::new();
    for _ in 0..8 {
        let store = store.clone();
        threads.push(std::thread::spawn(move || {
            let image = png();
            store.add(123, "window", &image, &image).unwrap()
        }));
    }
    let mut ids: Vec<_> = threads.into_iter().map(|t| t.join().unwrap()).collect();
    ids.sort();
    ids.dedup();
    assert_eq!(ids.len(), 8);
    assert_eq!(store.list(3).unwrap().len(), 3);
    assert_eq!(store.list(32).unwrap().len(), 8);
}
#[test]
fn exclusive_asset_creation_refuses_a_hardlink_collision_without_truncation() {
    let parent = fixture("asset-create-collision");
    let root = parent.join("store");
    let sentinel = parent.join("external.pshot");
    fs::write(&sentinel, b"SYNTH must never truncate").unwrap();
    let store = Store::create_new(&root).unwrap();
    let image = png();
    assert!(store
        .add_with_checkpoint(1, "area", &image, &image, |step| {
            if step == "created" {
                let txn = fs::read_dir(root.join("staging"))?.next().unwrap()?.path();
                fs::hard_link(&sentinel, txn.join("original.png"))?;
            }
            Ok(())
        })
        .is_err());
    assert_eq!(fs::read(&sentinel).unwrap(), b"SYNTH must never truncate");
    assert!(store.list(1).unwrap().is_empty());
}
#[test]
fn file_and_directory_symlinks_are_rejected_when_privilege_is_available() {
    let (root, store, id) = seeded("symlink");
    drop(store);
    let parent = root.parent().unwrap();
    let sentinel = parent.join("external.pshot");
    let image = png();
    fs::write(&sentinel, &image).unwrap();
    let probe = parent.join("probe-file-link");
    match std::os::windows::fs::symlink_file(&sentinel, &probe) {
        Err(error) if error.raw_os_error() == Some(1314) => {
            fs::write(
                parent.join("symlink-unqualified.txt"),
                format!("Native symlink creation unavailable (Windows privilege 1314): {error}\n"),
            )
            .unwrap();
            println!("UNQUALIFIED: file/directory symlinks: Windows privilege 1314; junction and hardlink tests remain real");
            return;
        }
        Err(error) => panic!("symlink fixture: {error}"),
        Ok(()) => {}
    }
    let asset = root.join("staging").join(&id).join("original.png");
    fs::rename(&asset, parent.join("preserved-original.png")).unwrap();
    std::os::windows::fs::symlink_file(&sentinel, &asset).unwrap();
    let directory = root.join("staging").join("b".repeat(32));
    std::os::windows::fs::symlink_dir(parent, &directory).unwrap();
    fs::write(root.join("entries").join("b".repeat(32)), b"").unwrap();
    let store = Store::open(&root).unwrap();
    assert!(store.read(&id).is_err());
    assert!(store.read(&"b".repeat(32)).is_err());
    assert_eq!(fs::read(&sentinel).unwrap(), image);
    fs::write(
        parent.join("symlink-qualified.txt"),
        b"Real Windows file and directory symlinks rejected; SYNTH sentinel unchanged\n",
    )
    .unwrap();
}
#[test]
fn root_paths_refuse_relative_device_unc_parent_and_dos_aliases() {
    let parent = fixture("root-paths");
    for path in [
        std::path::PathBuf::from("relative"),
        parent.join("..\\escaped"),
        parent.join("store."),
        parent.join("store "),
        parent.join("NUL"),
        parent.join("store:ads"),
        parent.join(".\\store"),
        std::path::PathBuf::from("\\\\?\\C:\\anything"),
        std::path::PathBuf::from("\\\\server\\share\\store"),
    ] {
        assert!(Store::create_new(&path).is_err(), "{}", path.display());
    }
}
