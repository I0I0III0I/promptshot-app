fn select_private_history_root(
    handoff: Result<Option<std::path::PathBuf>, String>,
    ordinary: impl FnOnce() -> Result<Option<std::path::PathBuf>, String>,
) -> Result<Option<std::path::PathBuf>, String> {
    match handoff? {
        Some(root) => Ok(Some(root)),
        None => ordinary(),
    }
}
fn private_store_root(root: std::path::PathBuf) -> std::path::PathBuf {
    if let Some(path) = root.to_str().and_then(|path| path.strip_prefix(r"\\?\")) {
        let bytes = path.as_bytes();
        if bytes.len() >= 3 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' && bytes[2] == b'\\' {
            return std::path::PathBuf::from(path);
        }
    }
    root
}
