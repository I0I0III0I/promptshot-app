use crate::{
    history_policy::{TimestampInput, RETENTION_MILLIS},
    history_store::*,
    purge_tests::seeded,
    tests::png,
};
use std::{fs, io, os::windows::fs::OpenOptionsExt};

#[test]
fn pins_block_leaf_and_directory_replacement_through_logical_commit() {
    let (root, store, id) = seeded("purge-pins");
    let txn = root.join("staging").join(&id);
    let mut reached = false;
    assert_eq!(
        store
            .delete_with_checkpoint(&id, |at| {
                if at == "before_tombstone" {
                    reached = true;
                    for p in [&txn, &root.join("entries"), &root.join("staging"), &root] {
                        assert!(fs::rename(p, p.with_extension("moved")).is_err());
                        assert!(fs::OpenOptions::new()
                            .access_mode(0x82)
                            .share_mode(7)
                            .custom_flags(0x02200000)
                            .open(p)
                            .is_err());
                    }
                    for p in [
                        txn.join("original.png"),
                        txn.join("thumbnail.png"),
                        txn.join("record.json"),
                        root.join("entries").join(&id),
                    ] {
                        assert!(fs::rename(&p, p.with_extension("moved")).is_err());
                        assert!(fs::OpenOptions::new().write(true).open(&p).is_err());
                    }
                }
                Ok(())
            })
            .unwrap(),
        DeleteOutcome::Erased
    );
    assert!(reached);
}

#[test]
fn locked_live_payload_refuses_and_locked_dead_payload_defers_without_resurrection() {
    for dead in [false, true] {
        let (root, store, id) = seeded("purge-filelocked");
        if dead {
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
        }
        let path = root.join("staging").join(&id).join("original.png");
        let before = fs::read(&path).unwrap();
        let lock = fs::OpenOptions::new()
            .read(true)
            .share_mode(0)
            .open(&path)
            .unwrap();
        let result = store.delete(&id);
        if dead {
            assert_eq!(result.unwrap(), DeleteOutcome::Deferred);
            assert!(store.list(32).unwrap().is_empty());
            assert_eq!(store.read(&id).unwrap_err().kind(), io::ErrorKind::NotFound);
        } else {
            assert!(result.is_err());
        }
        drop(lock);
        assert_eq!(fs::read(&path).unwrap(), before);
        assert_eq!(store.delete(&id).unwrap(), DeleteOutcome::Erased);
    }
}

#[test]
fn hardlinks_symlinks_and_junctions_are_never_erased() {
    for case in ["hardlink", "symlink", "junction"] {
        let (root, store, id) = seeded(case);
        let parent = root.parent().unwrap();
        let txn = root.join("staging").join(&id);
        let sentinel = parent.join("external.pshot");
        fs::write(&sentinel, b"SYNTH external immutable").unwrap();
        drop(store); // Mutation fixture setup, never release pins inside delete.
        if case == "junction" {
            let preserved = parent.join("preserved-transaction");
            fs::rename(&txn, &preserved).unwrap();
            let out = std::process::Command::new("cmd.exe")
                .args(["/d", "/c", "mklink", "/J"])
                .arg(&txn)
                .arg(&preserved)
                .output()
                .unwrap();
            assert!(
                out.status.success(),
                "{}",
                String::from_utf8_lossy(&out.stderr)
            );
        } else {
            let leaf = txn.join("original.png");
            fs::rename(&leaf, parent.join("preserved-original.png")).unwrap();
            if case == "hardlink" {
                fs::hard_link(&sentinel, &leaf).unwrap();
            } else {
                std::os::windows::fs::symlink_file(&sentinel, &leaf)
                    .expect("native symlink capability required");
            }
        }
        let store = Store::open(&root).unwrap();
        assert!(store.delete(&id).is_err(), "{case}");
        assert_eq!(
            fs::metadata(root.join("entries").join(&id)).unwrap().len(),
            0
        );
        let page = store
            .purge_expired(
                TimestampInput::UnixMillis(RETENTION_MILLIS as i128 + 1),
                32,
                None,
            )
            .unwrap();
        assert_eq!(page.refused, 1);
        assert_eq!(fs::read(&sentinel).unwrap(), b"SYNTH external immutable");
        assert!(txn.exists());
    }
}

#[test]
fn unknown_names_and_malformed_markers_are_preserved() {
    for name in ["user.pshot", "user.PSHOT", "extra", "nested"] {
        let (root, store, id) = seeded("purge-unknown");
        let extra = root.join("staging").join(&id).join(name);
        if name == "nested" {
            fs::create_dir(&extra).unwrap();
        } else {
            fs::write(&extra, b"SYNTH preserve").unwrap();
        }
        assert!(store.delete(&id).is_err());
        assert!(extra.exists());
        assert_eq!(
            fs::metadata(root.join("entries").join(&id)).unwrap().len(),
            0
        );
    }
    for bytes in [b"xx".as_slice(), b"\0\0"] {
        let (root, store, id) = seeded("purge-malformed-marker");
        fs::write(root.join("entries").join(&id), bytes).unwrap();
        assert!(store.delete(&id).is_err());
        assert!(store.list(32).is_err());
        assert!(root.join("staging").join(&id).join("original.png").exists());
    }
}

#[test]
fn tombstone_at_full_capacity_reopens_and_releases_slot_only_after_erasure() {
    for stop in ["tombstone", "directory"] {
        let (root, store, id) = seeded("purge-full-capacity");
        let image = png();
        assert!(store
            .add_with_checkpoint(0, "area", &image, &image, |at| if at == "created" {
                Err(io::Error::other("orphan"))
            } else {
                Ok(())
            })
            .is_err());
        for _ in 0..510 {
            store.add(0, "area", &image, &image).unwrap();
        }
        assert_eq!(
            store
                .delete_with_checkpoint(&id, |at| if at == stop {
                    Err(io::Error::other("defer"))
                } else {
                    Ok(())
                })
                .unwrap(),
            DeleteOutcome::Deferred
        );
        assert_eq!(
            store.add(0, "area", &image, &image).unwrap_err().kind(),
            io::ErrorKind::StorageFull
        );
        assert_eq!(
            fs::read_dir(root.join("staging")).unwrap().count(),
            if stop == "directory" { 511 } else { 512 }
        );
        drop(store);
        let store = Store::open(&root).unwrap();
        assert_eq!(store.delete(&id).unwrap(), DeleteOutcome::Erased);
        let new = store.add(0, "area", &image, &image).unwrap();
        assert!(store.read(&new).is_ok());
        assert_eq!(fs::read_dir(root.join("staging")).unwrap().count(), 512);
        drop(store);
        assert!(Store::open(&root).is_ok());
    }
}

#[test]
fn directory_reference_defers_physical_completion_until_last_handle_closes() {
    let (root, store, id) = seeded("directory-reference");
    let directory = fs::OpenOptions::new()
        .read(true)
        .share_mode(7)
        .custom_flags(0x02200000)
        .open(root.join("staging").join(&id))
        .unwrap();
    assert_eq!(store.delete(&id).unwrap(), DeleteOutcome::Deferred);
    assert!(store.list(32).unwrap().is_empty());
    assert!(root.join("entries").join(&id).exists());
    drop(directory);
    assert_eq!(store.delete(&id).unwrap(), DeleteOutcome::Erased);
    assert!(!root.join("staging").join(&id).exists());
}
#[test]
fn cursor_is_store_and_instant_bound_and_excludes_later_additions() {
    let (_, store, _) = seeded("purge-cursor");
    let image = png();
    for _ in 0..3 {
        store.add(0, "area", &image, &image).unwrap();
    }
    let now = TimestampInput::UnixMillis(RETENTION_MILLIS as i128 + 1);
    let page = store.purge_expired(now, 1, None).unwrap();
    let later = store.add(0, "area", &image, &image).unwrap();
    let mut cursor = page.next;
    let mut count = page.scanned;
    while cursor.is_some() {
        let page = store.purge_expired(now, 1, cursor).unwrap();
        count += page.scanned;
        cursor = page.next;
    }
    assert_eq!(count, 4);
    assert!(store.read(&later).is_ok());
    let invalid = TimestampInput::Invalid;
    let page = store.purge_expired(invalid, 1, None).unwrap();
    // Make a multi-ID snapshot for negative cursor tests.
    store.add(0, "area", &image, &image).unwrap();
    drop(page);
    let page = store.purge_expired(invalid, 1, None).unwrap();
    assert!(store.purge_expired(now, 1, page.next).is_err());
    let page = store.purge_expired(invalid, 1, None).unwrap();
    let (_, other, _) = seeded("purge-foreign-cursor");
    assert!(other.purge_expired(invalid, 1, page.next).is_err());
}

#[test]
fn live_acl_changes_refuse_deletion_without_permission_repair() {
    for case in [
        "root",
        "entries",
        "staging",
        "transaction",
        "commit",
        "original",
        "thumbnail",
        "record",
    ] {
        let (root, store, id) = seeded("purge-acl");
        let path = match case {
            "root" => root.clone(),
            "entries" | "staging" => root.join(case),
            "transaction" => root.join("staging").join(&id),
            "commit" => root.join("entries").join(&id),
            _ => root.join("staging").join(&id).join(format!(
                "{}.{}",
                case,
                if case == "record" { "json" } else { "png" }
            )),
        };
        let script = format!(
            r#"$ErrorActionPreference='Stop'; $p='{}'; $a=if ((Get-Item -LiteralPath $p).PSIsContainer) {{New-Object System.Security.AccessControl.DirectorySecurity}} else {{New-Object System.Security.AccessControl.FileSecurity}}; $a.SetSecurityDescriptorSddlForm((Get-Acl -LiteralPath $p).Sddl,[System.Security.AccessControl.AccessControlSections]::Access); $r=New-Object System.Security.AccessControl.FileSystemAccessRule([System.Security.Principal.SecurityIdentifier]'S-1-1-0','Read','Allow'); $a.AddAccessRule($r); if ((Get-Item -LiteralPath $p).PSIsContainer) {{[System.IO.Directory]::SetAccessControl($p,$a)}} else {{[System.IO.File]::SetAccessControl($p,$a)}}; (Get-Acl -LiteralPath $p).Sddl"#,
            path.display().to_string().replace('\'', "''")
        );
        let out = std::process::Command::new("powershell.exe")
            .args(["-NoProfile", "-NonInteractive", "-Command", &script])
            .output()
            .unwrap();
        assert!(
            out.status.success(),
            "{case}: {}",
            String::from_utf8_lossy(&out.stderr)
        );
        assert!(store.delete(&id).is_err(), "{case}");
        assert_eq!(
            fs::metadata(root.join("entries").join(&id)).unwrap().len(),
            0
        );
        assert!(root.join("staging").join(&id).join("original.png").exists());
        let read = format!(
            "(Get-Acl -LiteralPath '{}').Sddl",
            path.display().to_string().replace('\'', "''")
        );
        let after = std::process::Command::new("powershell.exe")
            .args(["-NoProfile", "-NonInteractive", "-Command", &read])
            .output()
            .unwrap();
        assert!(after.status.success());
        assert_eq!(out.stdout, after.stdout, "ACL repaired: {case}");
    }
}
