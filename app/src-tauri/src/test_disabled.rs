//! Build normal : points d'entrée des bancs de test réduits à des no-op.
//!
//! Les vrais modules (`test_fixture`, `test_diagnostic`, `test_webview_profile`,
//! `test_history_handoff`, `history_witness`) ne sont compilés que sous `cargo test` ou avec
//! `--features qa` : leur code (E/S de diagnostic, FFI Win32, tube hérité) est absent de
//! l'application installée. Ces remplaçants gardent les mêmes signatures pour que les appels du
//! socle restent inchangés ; chacun retourne la valeur du « chemin ordinaire » (aucun banc actif).

/// Motif synthétique 4K (`--test-image-4k`) : jamais injecté hors build QA.
pub(crate) mod fixture {
    pub fn inject_if_requested(_app: &tauri::AppHandle, _args: &[String]) -> bool {
        false
    }
}

/// Sorties diagnostiques PROMPTSHOT_TEST_OUT : aucune sérialisation ni écriture.
pub(crate) mod diagnostic {
    use std::io;

    pub(crate) fn callback(_name: &str, _bytes: impl FnOnce() -> io::Result<Vec<u8>>) {}

    pub(crate) fn record_failure(_name: &str, _error: &io::Error) {}

    pub(crate) fn phase_enabled() -> bool {
        false
    }

    pub(crate) fn publish(_name: &str, _bytes: &[u8]) -> io::Result<()> {
        Ok(())
    }
}

/// Profil WebView et historique isolés : le profil et l'historique réels sont toujours utilisés.
pub(crate) mod webview_profile {
    use std::{ffi::OsString, path::PathBuf};

    pub(crate) fn prepare<R: tauri::Runtime>(
        _context: &mut tauri::Context<R>,
        _test_out: Option<OsString>,
    ) -> Result<(), String> {
        Ok(())
    }

    pub(crate) fn reserve_history<R: tauri::Runtime>(
        _context: &tauri::Context<R>,
        _test_out: Option<OsString>,
    ) -> Result<Option<PathBuf>, String> {
        Ok(None)
    }

    pub(crate) fn publish_history_root(_store: &crate::history_store::Store) -> std::io::Result<()> {
        Ok(())
    }

    pub(crate) fn install_witness(
        builder: tauri::Builder<tauri::Wry>,
        _context: &tauri::Context<tauri::Wry>,
    ) -> tauri::Builder<tauri::Wry> {
        builder
    }
}

/// Passation d'historique par tube hérité : jamais lue hors build QA.
pub(crate) mod history_handoff {
    use std::{
        ffi::OsString,
        io,
        path::{Path, PathBuf},
    };

    pub(crate) fn prepare(
        _trace: Option<&Path>,
        _udf: Option<&Path>,
        _channel: Option<OsString>,
    ) -> io::Result<Option<PathBuf>> {
        Ok(None)
    }
}
