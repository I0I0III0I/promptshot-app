use crate::{
    history_store::Store,
    tests::{fixture, png},
};
use std::{fs, path::Path, process::Command};

// Independent OS view, not the product verifier. ACL mutations are ONLY on
// newly allocated SYNTH paths below the dedicated ACL fixtures directory.
fn ps(path: &Path, script: &str) -> String {
    assert!(
        path.to_string_lossy()
            .replace('\\', "/")
            .contains("/out/v2-history-store-capacity/fixtures/")
            || std::env::var_os("V2_PURGE_FIXTURES").is_some_and(|root| {
                let root = std::path::PathBuf::from(root);
                let text = root.to_string_lossy().replace('\\', "/");
                (text.contains("/out/v2-history-purge/fixtures/")
                    || text.contains("/out/v2-history-crash/fixtures/"))
                    && path.starts_with(root)
            })
    );
    let output = Command::new("powershell.exe")
        .args(["-NoProfile", "-NonInteractive", "-Command"])
        .arg(format!(
            "$ErrorActionPreference='Stop'; $p='{}'; {}",
            path.display().to_string().replace('\'', "''"),
            script
        ))
        .output()
        .unwrap();
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    String::from_utf8(output.stdout).unwrap()
}
fn check(path: &Path, root: bool, directory: bool) {
    let result = ps(
        path,
        &format!(
            r#"
$a=Get-Acl -LiteralPath $p; $sid=[System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value;
if ($a.GetOwner([System.Security.Principal.SecurityIdentifier]).Value -ne $sid) {{ throw 'owner' }};
if ($a.AreAccessRulesProtected -ne ${root}) {{ throw 'protection' }};
$r=@($a.GetAccessRules($true,$true,[System.Security.Principal.SecurityIdentifier]));
if ($r.Count -ne 1) {{ throw ('ace count '+$r.Count) }};
if ($r[0].IdentityReference.Value -ne $sid -or $r[0].AccessControlType -ne 'Allow' -or [int]$r[0].FileSystemRights -ne 2032127) {{ throw 'principal/rights' }};
if ($r[0].IsInherited -ne ${inherited}) {{ throw 'inheritance' }};
if ([int]$r[0].InheritanceFlags -ne {flags} -or [int]$r[0].PropagationFlags -ne 0) {{ throw 'flags' }};
$a.Sddl
"#,
            root = root,
            inherited = !root,
            flags = if directory { 3 } else { 0 }
        ),
    );
    println!("ACL {} {}", path.display(), result.trim());
}

#[test]
fn acl_reopen_refuses_broad_or_unknown_descriptors_without_repair() {
    for case in [
        "root",
        "entries",
        "staging",
        "marker",
        "transaction",
        "original",
        "thumbnail",
        "record",
        "commit",
        "unprotected",
        "explicit-child",
        "orphan",
        "orphan-large-store",
    ] {
        let parent = fixture(&format!("acl-reject-{case}"));
        let root = parent.join("store");
        let image = png();
        let store = Store::create_new(&root).unwrap();
        let id = store.add(1, "area", &image, &image).unwrap();
        if case == "orphan-large-store" {
            for i in 1..206 {
                store.add(i, "area", &image, &image).unwrap();
            }
        }
        drop(store);
        let target = match case {
            "root" | "unprotected" => root.clone(),
            "entries" | "staging" => root.join(case),
            "marker" => root.join("store.json"),
            "transaction" | "explicit-child" => root.join("staging").join(&id),
            "commit" => root.join("entries").join(&id),
            "orphan" | "orphan-large-store" => {
                let p = root.join("staging").join("a".repeat(32));
                fs::create_dir(&p).unwrap();
                p
            }
            _ => root.join("staging").join(&id).join(format!(
                "{}.{}",
                case,
                if case == "record" { "json" } else { "png" }
            )),
        };
        fs::write(parent.join("sentinel.pshot"), b"SYNTH external unchanged").unwrap();
        let script = if case == "unprotected" {
            "$a=if ((Get-Item -LiteralPath $p).PSIsContainer) {New-Object System.Security.AccessControl.DirectorySecurity} else {New-Object System.Security.AccessControl.FileSecurity}; $a.SetSecurityDescriptorSddlForm((Get-Acl -LiteralPath $p).Sddl,[System.Security.AccessControl.AccessControlSections]::Access); $a.SetAccessRuleProtection($false,$true); if ((Get-Item -LiteralPath $p).PSIsContainer) {[System.IO.Directory]::SetAccessControl($p,$a)} else {[System.IO.File]::SetAccessControl($p,$a)}; (Get-Acl -LiteralPath $p).Sddl"
        } else if case == "explicit-child" {
            "$a=if ((Get-Item -LiteralPath $p).PSIsContainer) {New-Object System.Security.AccessControl.DirectorySecurity} else {New-Object System.Security.AccessControl.FileSecurity}; $a.SetSecurityDescriptorSddlForm((Get-Acl -LiteralPath $p).Sddl,[System.Security.AccessControl.AccessControlSections]::Access); $a.SetAccessRuleProtection($true,$true); if ((Get-Item -LiteralPath $p).PSIsContainer) {[System.IO.Directory]::SetAccessControl($p,$a)} else {[System.IO.File]::SetAccessControl($p,$a)}; (Get-Acl -LiteralPath $p).Sddl"
        } else {
            "$a=if ((Get-Item -LiteralPath $p).PSIsContainer) {New-Object System.Security.AccessControl.DirectorySecurity} else {New-Object System.Security.AccessControl.FileSecurity}; $a.SetSecurityDescriptorSddlForm((Get-Acl -LiteralPath $p).Sddl,[System.Security.AccessControl.AccessControlSections]::Access); $r=New-Object System.Security.AccessControl.FileSystemAccessRule([System.Security.Principal.SecurityIdentifier]'S-1-1-0','Read','Allow'); $a.AddAccessRule($r); if ((Get-Item -LiteralPath $p).PSIsContainer) {[System.IO.Directory]::SetAccessControl($p,$a)} else {[System.IO.File]::SetAccessControl($p,$a)}; (Get-Acl -LiteralPath $p).Sddl"
        };
        let before = ps(&target, script);
        let error = Store::open(&root).err().expect("reopened modified ACL");
        assert!(
            error.to_string().contains("private"),
            "unexpected failure for {case}: {error}"
        );
        assert_eq!(
            ps(&target, "(Get-Acl -LiteralPath $p).Sddl"),
            before,
            "silent repair: {case}"
        );
        assert_eq!(
            fs::read(parent.join("sentinel.pshot")).unwrap(),
            b"SYNTH external unchanged"
        );
    }
}

#[test]
fn acl_root_created_protected_and_payloads_inherit_current_user_only() {
    let parent = fixture("acl-created");
    let root = parent.join("store");
    let parent_acl = ps(&parent, "(Get-Acl -LiteralPath $p).Sddl");
    let store = Store::create_new(&root).unwrap();
    // Observe root before any capture; current marker remains exclusively held.
    check(&root, true, true);
    let image = png();
    let id = store.add(1, "area", &image, &image).unwrap();
    drop(store);
    for (path, is_root, is_dir) in [
        (root.clone(), true, true),
        (root.join("entries"), false, true),
        (root.join("staging"), false, true),
        (root.join("store.json"), false, false),
        (root.join("entries").join(&id), false, false),
        (root.join("staging").join(&id), false, true),
        (
            root.join("staging").join(&id).join("original.png"),
            false,
            false,
        ),
        (
            root.join("staging").join(&id).join("thumbnail.png"),
            false,
            false,
        ),
        (
            root.join("staging").join(&id).join("record.json"),
            false,
            false,
        ),
    ] {
        check(&path, is_root, is_dir);
    }
    assert_eq!(
        Store::open(&root).unwrap().read(&id).unwrap().original,
        image
    );
    assert_eq!(
        ps(&parent, "(Get-Acl -LiteralPath $p).Sddl"),
        parent_acl,
        "parent ACL changed"
    );
    fs::write(
        parent.join("acl-qualified.txt"),
        b"SYNTH real protected DACL and inherited descendants checked\n",
    )
    .unwrap();
}
