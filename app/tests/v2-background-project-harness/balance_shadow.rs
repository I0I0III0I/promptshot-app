#[test]
fn balance_shadow_optional_validation_and_bounds() {
    let base = serde_json::json!({"w":5,"h":3,"crop":null});
    let mut d = base.clone();
    d["presentationShadow"] = true.into();
    assert!(validate_background_document(&d).is_ok());
    d["presentationShadow"] = "bad".into();
    assert!(validate_background_document(&d).is_err());
    d = base.clone();
    d["background"] = serde_json::json!({"version":1,"padding":3,"ratio":"16:9","alignment":"bottom-right","autoBalance":true,"fill":{"type":"solid","color":"#ffffff"}});
    assert!(validate_background_document(&d).is_ok());
    d["background"]["autoBalance"] = 0.into();
    assert!(validate_background_document(&d).is_err());
    d = serde_json::json!({"w":16300,"h":1,"crop":null,"presentationShadow":true});
    assert!(validate_background_document(&d).is_err());
    assert!(validate_background_document(&base).is_ok());
}
