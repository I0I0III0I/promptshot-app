fn main() {
    let path = std::path::Path::new("../../src-tauri/src/project.rs");
    let source = std::fs::read_to_string(path).unwrap();
    let start = source.find("const MAX_BYTES:").unwrap();
    let end = source.find("fn read_project(").unwrap();
    // Exact contiguous production validation source, no rewritten test copy.
    std::fs::write(
        std::path::Path::new(&std::env::var("OUT_DIR").unwrap()).join("validator.rs"),
        &source[start..end],
    )
    .unwrap();
    let extra = std::path::Path::new("../../src-tauri/src/project_background.rs");
    std::fs::copy(
        extra,
        std::path::Path::new(&std::env::var("OUT_DIR").unwrap()).join("project_background.rs"),
    )
    .unwrap();
    println!("cargo:rerun-if-changed={}", extra.display());
    println!("cargo:rerun-if-changed={}", path.display());
}
