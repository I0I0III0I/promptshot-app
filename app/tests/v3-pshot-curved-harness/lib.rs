#![allow(dead_code)]
include!(concat!(env!("OUT_DIR"), "/project_codec.rs"));

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn final_pass_browser_line_colour_and_image_dimensions_preserve_exact_bytes() {
        let Some(root)=std::env::var_os("PROMPTSHOT_EDITOR_PASS_FIXTURES") else {return};
        let dir=tempfile::tempdir().unwrap();
        for name in ["dark-curved","light-curved","dark-resized","light-resized"] {
            let json=std::fs::read_to_string(Path::new(&root).join(format!("{name}.pshot"))).unwrap();
            let path=dir.path().join(format!("{name}.pshot"));
            validate_json(&json).unwrap();atomic_write(&path,&json).unwrap();
            let reopened=read_project(&path).unwrap();assert_eq!(reopened,json);
            let f:serde_json::Value=serde_json::from_str(&reopened).unwrap();
            assert_eq!(f["document"]["sources"][0]["transform"][0],0.5);
            if name.ends_with("curved") {
                let a=&f["document"]["annotations"][0];
                assert_eq!(a["type"],"line");assert_eq!(a["color"],"#8B35D1");
                assert!(a["control"]["y"].as_f64().unwrap()<45.0);
            }
        }
    }
    fn fixture(name: &str) -> String {
        std::fs::read_to_string(
            Path::new(env!("CARGO_MANIFEST_DIR"))
                .join("fixtures")
                .join(format!("{name}.pshot")),
        )
        .unwrap()
    }
    #[test]
    fn frontend_fixtures_save_open_exact_bytes() {
        let out = Path::new(env!("CARGO_MANIFEST_DIR")).join("target/readback");
        std::fs::create_dir_all(&out).unwrap();
        for name in [
            "double-curved",
            "standard",
            "curved",
            "double",
            "thin",
            "double-false",
            "filled-legacy",
            "filled-zero",
            "filled-rounded",
            "workspace",
        ] {
            let json = fixture(name);
            validate_json(&json).unwrap();
            let p = out.join(format!("{name}.pshot"));
            atomic_write(&p, &json).unwrap();
            assert_eq!(read_project(&p).unwrap(), json, "{name}: bytes changed");
            let parsed: serde_json::Value =
                serde_json::from_str(&read_project(&p).unwrap()).unwrap();
            assert_eq!(parsed["version"], 1);
            if name == "double-curved" {
                assert_eq!(parsed["document"]["annotations"][0]["curved"], true);
                assert_eq!(parsed["document"]["annotations"][0]["style"], "double");
            } else if name != "double-false" {
                assert!(parsed["document"]["annotations"][0].get("curved").is_none());
            }
        }
    }
    #[test]
    fn workspace_extension_roundtrips_world_crop_and_refuses_invalid_order() {
        let mut f:serde_json::Value=serde_json::from_str(&fixture("filled-rounded")).unwrap();
        f["document"]["workspace"]=serde_json::json!({"version":1,"imageOrder":[1,0]});
        f["document"]["crop"]=serde_json::json!({"x":-30,"y":-20,"w":450,"h":340});
        let dir=tempfile::tempdir().unwrap();let path=dir.path().join("workspace.pshot");
        atomic_write(&path,&f.to_string()).unwrap();assert_eq!(read_project(&path).unwrap(),f.to_string());
        for order in [serde_json::json!([0,0]),serde_json::json!([1]),serde_json::json!([0,2])]{
            let mut bad=f.clone();bad["document"]["workspace"]["imageOrder"]=order;
            assert!(atomic_write(&path,&bad.to_string()).is_err());assert_eq!(read_project(&path).unwrap(),f.to_string());
        }
    }
    #[test]
    fn existing_legacy_file_can_be_replaced_with_curved_double() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("ancien été.pshot");
        atomic_write(&p, &fixture("double")).unwrap();
        atomic_write(&p, &fixture("double-curved")).unwrap();
        assert_eq!(read_project(&p).unwrap(), fixture("double-curved"));
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 1);
    }
    #[test]
    fn invalid_input_or_future_target_cannot_replace_valid_bytes() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("safe.pshot");
        let old = fixture("double");
        atomic_write(&p, &old).unwrap();
        let mut bad: serde_json::Value = serde_json::from_str(&fixture("double-curved")).unwrap();
        for (field, value) in [
            ("version", serde_json::json!(2)),
            ("format", serde_json::json!("other")),
        ] {
            let mut f = bad.clone();
            f[field] = value;
            assert!(atomic_write(&p, &f.to_string()).is_err());
            assert_eq!(read_project(&p).unwrap(), old);
        }
        bad["document"]["w"] = 16385.into();
        assert!(atomic_write(&p, &bad.to_string()).is_err());
        assert_eq!(read_project(&p).unwrap(), old);
        let future = old.replace("\"version\":1", "\"version\":2");
        std::fs::write(&p, &future).unwrap();
        assert!(atomic_write(&p, &fixture("double-curved")).is_err());
        assert_eq!(std::fs::read_to_string(&p).unwrap(), future);
    }
}
