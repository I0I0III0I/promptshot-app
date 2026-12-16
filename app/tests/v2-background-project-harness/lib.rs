#![cfg(test)]
include!("balance_shadow.rs");
include!(concat!(env!("OUT_DIR"), "/validator.rs"));
#[test]
fn frontend_native_background_acceptance_agrees() {
    let corpus: serde_json::Value = serde_json::from_str(include_str!(
        "../out/v2-background-core/project-corpus.json"
    ))
    .unwrap();
    let cases = corpus.as_array().unwrap();
    assert!(cases.len() >= 40);
    for case in cases {
        let result = validate_json(&case["file"].to_string());
        assert_eq!(
            result.is_ok(),
            case["accepted"].as_bool().unwrap(),
            "{}: {:?}",
            case["name"],
            result
        );
    }
    println!("{} real frontend/native project cases agree", cases.len());
}
