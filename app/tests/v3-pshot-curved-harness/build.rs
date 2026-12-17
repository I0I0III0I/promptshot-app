fn main() {
    let root = std::path::PathBuf::from(std::env::var("CARGO_MANIFEST_DIR").unwrap());
    let source_path = root.join("../../src-tauri/src/project.rs");
    let background_path = root.join("../../src-tauri/src/project_background.rs");
    let source = std::fs::read_to_string(&source_path).unwrap();
    // Exact contiguous production IO/validation, stopping before Tauri/window state.
    let start = source.find("use std::path::{Path, PathBuf};").unwrap();
    let end = source
        .find("use std::collections::{HashMap, HashSet};")
        .unwrap();
    let out = std::path::PathBuf::from(std::env::var("OUT_DIR").unwrap());
    std::fs::write(out.join("project_codec.rs"), &source[start..end]).unwrap();
    std::fs::copy(&background_path, out.join("project_background.rs")).unwrap();
    println!("cargo:rerun-if-changed={}", source_path.display());
    println!("cargo:rerun-if-changed={}", background_path.display());
}
