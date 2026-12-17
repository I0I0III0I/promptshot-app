use std::{env, fs, path::PathBuf};
fn function(s: &str, name: &str) -> String {
    let start = s.find(name).unwrap();
    let body = start + s[start..].find('{').unwrap();
    let mut depth = 1;
    let mut end = body + 1;
    while depth > 0 {
        match s.as_bytes()[end] {
            b'{' => depth += 1,
            b'}' => depth -= 1,
            _ => {}
        }
        end += 1;
    }
    s[start..end].to_owned()
}
fn main() {
    let root = PathBuf::from(env::var("CARGO_MANIFEST_DIR").unwrap());
    let path = root.join("../../src-tauri/src/quick.rs");
    println!("cargo:rerun-if-changed={}", path.display());
    let s = fs::read_to_string(path).unwrap();
    let mut body =
        s[s.find("pub const LABEL").unwrap()..s.find("/// Fenêtre créée").unwrap()].to_string();
    for name in [
        "fn remember_closed(",
        "fn restore_closed(",
        "pub(crate) fn restore_history_snapshot(",
    ] {
        body.push_str(&function(&s, name));
    }
    body.push_str(&function(&s, "fn item(id: u64)"));
    fs::write(
        PathBuf::from(env::var("OUT_DIR").unwrap()).join("exact_quick.rs"),
        body,
    )
    .unwrap();
}
