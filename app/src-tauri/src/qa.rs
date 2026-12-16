//! Porte unique des crochets de bancs de test (variables PROMPTSHOT_TEST_OUT, PROMPTSHOT_CONFIG_DIR…).
//!
//! Le build normal ne lit aucune de ces variables : sorties diagnostiques, copies de captures,
//! profils WebView isolés et réglages redirigés y sont impossibles. Ils ne s'ouvrent que sous
//! `cargo test` ou dans un build QA explicite (`--features qa`).
use std::ffi::OsString;

/// Vrai seulement pour `cargo test` et les builds compilés avec `--features qa`.
pub const ENABLED: bool = cfg!(any(test, feature = "qa"));

/// Équivalent de `std::env::var_os`, toujours `None` hors build QA.
pub fn var_os(name: &str) -> Option<OsString> {
    if ENABLED { std::env::var_os(name) } else { None }
}

/// Équivalent de `std::env::var`, toujours en erreur hors build QA.
pub fn var(name: &str) -> Result<String, std::env::VarError> {
    if ENABLED { std::env::var(name) } else { Err(std::env::VarError::NotPresent) }
}
