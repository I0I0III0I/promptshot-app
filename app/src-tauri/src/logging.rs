//! Journal persistant (axe 8 de l'audit) : en release, `windows_subsystem = "windows"` n'a pas de
//! console, les messages partaient dans le vide. Le journal est un fichier tournant dans le dossier de
//! logs de l'application (%LOCALAPPDATA%\<identifiant>\logs), 100 % local : rien n'est envoyé ailleurs.
//! Règle : jamais de contenu de capture ni de texte OCR dans un message, seulement des erreurs et états.
//!
//! Niveaux : `info` en release, `debug` en développement (copie aussi sur stderr). Les crates tierces
//! ne remontent qu'à partir de `warn`. Avant l'ouverture du fichier (setup Tauri), les lignes sont
//! gardées en mémoire (borné) puis écrites dès que le dossier est connu.
use std::fs::{self, File, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError};
use std::time::{SystemTime, UNIX_EPOCH};

use log::{Level, LevelFilter, Log, Metadata, Record};

/// Taille maximale d'un fichier avant rotation.
const MAX_BYTES: u64 = 1024 * 1024;
/// Nombre de fichiers conservés (courant compris) : promptshot.log, promptshot.1.log, promptshot.2.log.
const KEEP: usize = 3;
/// Lignes gardées en mémoire avant l'ouverture du fichier.
const PENDING_MAX: usize = 256;
const FILE_STEM: &str = "promptshot";

const OWN_LEVEL: LevelFilter = if cfg!(debug_assertions) { LevelFilter::Debug } else { LevelFilter::Info };
const THIRD_PARTY_LEVEL: LevelFilter = LevelFilter::Warn;
const ECHO_STDERR: bool = cfg!(debug_assertions);

struct Sink {
    dir: Option<PathBuf>,
    file: Option<File>,
    size: u64,
    pending: Vec<String>,
}

struct FileLogger {
    sink: Mutex<Sink>,
}

static LOGGER: FileLogger = FileLogger {
    sink: Mutex::new(Sink { dir: None, file: None, size: 0, pending: Vec::new() }),
};

/// Seules les cibles de la crate (`promptshot_lib::…`) descendent sous `warn`.
fn enabled_for(target: &str, level: Level) -> bool {
    let max = if target.starts_with("promptshot") { OWN_LEVEL } else { THIRD_PARTY_LEVEL };
    level <= max
}

impl Log for FileLogger {
    fn enabled(&self, metadata: &Metadata) -> bool {
        enabled_for(metadata.target(), metadata.level())
    }

    fn log(&self, record: &Record) {
        if !self.enabled(record.metadata()) {
            return;
        }
        let line = format_line(SystemTime::now(), record.level(), record.target(), &record.args().to_string());
        if ECHO_STDERR {
            // Écriture faillible : eprintln! paniquerait sur un stderr fermé.
            let _ = std::io::stderr().write_all(line.as_bytes());
        }
        self.sink.lock().unwrap_or_else(PoisonError::into_inner).write(&line);
    }

    fn flush(&self) {
        if let Some(f) = self.sink.lock().unwrap_or_else(PoisonError::into_inner).file.as_mut() {
            let _ = f.flush();
        }
    }
}

impl Sink {
    fn write(&mut self, line: &str) {
        let Some(dir) = self.dir.clone() else {
            if self.pending.len() < PENDING_MAX {
                self.pending.push(line.to_owned());
            }
            return;
        };
        if self.file.is_none() && !self.reopen(&dir) {
            return;
        }
        // Fichier plein (y compris celui d'un lancement précédent) : rotation avant d'écrire.
        if self.size > 0 && self.size + line.len() as u64 > MAX_BYTES {
            self.file = None;
            rotate(&dir);
            if !self.reopen(&dir) {
                return;
            }
        }
        if let Some(f) = self.file.as_mut() {
            if f.write_all(line.as_bytes()).is_ok() {
                self.size += line.len() as u64;
            }
        }
    }

    fn reopen(&mut self, dir: &Path) -> bool {
        match open_current(dir) {
            Ok((f, size)) => {
                self.file = Some(f);
                self.size = size;
                true
            }
            Err(_) => false,
        }
    }
}

fn current_path(dir: &Path) -> PathBuf {
    dir.join(format!("{FILE_STEM}.log"))
}

fn numbered_path(dir: &Path, n: usize) -> PathBuf {
    dir.join(format!("{FILE_STEM}.{n}.log"))
}

fn open_current(dir: &Path) -> std::io::Result<(File, u64)> {
    let f = OpenOptions::new().create(true).append(true).open(current_path(dir))?;
    let size = f.metadata().map(|m| m.len()).unwrap_or(0);
    Ok((f, size))
}

/// promptshot.log → .1.log → … ; le plus ancien est supprimé.
fn rotate(dir: &Path) {
    if KEEP < 2 {
        let _ = fs::remove_file(current_path(dir));
        return;
    }
    let _ = fs::remove_file(numbered_path(dir, KEEP - 1));
    for n in (1..KEEP - 1).rev() {
        let _ = fs::rename(numbered_path(dir, n), numbered_path(dir, n + 1));
    }
    let _ = fs::rename(current_path(dir), numbered_path(dir, 1));
}

/// « 2026-12-17T08:30:05.123Z INFO  cible message » (UTC : pas de dépendance de fuseau).
fn format_line(at: SystemTime, level: Level, target: &str, message: &str) -> String {
    let d = at.duration_since(UNIX_EPOCH).unwrap_or_default();
    let secs = d.as_secs();
    let (y, mo, day) = civil_from_days((secs / 86_400) as i64);
    let rem = secs % 86_400;
    let target = target.strip_prefix("promptshot_lib::").unwrap_or(target);
    format!(
        "{y:04}-{mo:02}-{day:02}T{:02}:{:02}:{:02}.{:03}Z {level:<5} {target} {message}\n",
        rem / 3600,
        (rem / 60) % 60,
        rem % 60,
        d.subsec_millis()
    )
}

/// Jours depuis 1970-01-01 → (année, mois, jour) dans le calendrier grégorien (algorithme de H. Hinnant).
fn civil_from_days(z: i64) -> (i64, u32, u32) {
    let z = z + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let m = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    let y = yoe + era * 400 + i64::from(m <= 2);
    (y, m, d)
}

/// Journalise (warn) l'échec d'une opération dont le résultat était ignoré (`let _ =`) :
/// événement non transmis, travail non posté sur le fil principal…
pub fn check<T, E: std::fmt::Display>(context: &str, result: Result<T, E>) {
    if let Err(e) = result {
        log::warn!("{context} : {e}");
    }
}

/// Installe le journal (en mémoire jusqu'à `attach_dir`) et le crochet de panique. Idempotent.
pub fn init() {
    if log::set_logger(&LOGGER).is_ok() {
        log::set_max_level(OWN_LEVEL.max(THIRD_PARTY_LEVEL));
        install_panic_hook();
    }
}

/// Ouvre le fichier dans `dir` (créé au besoin) et y vide les lignes gardées en mémoire.
pub fn attach_dir(dir: PathBuf) {
    if let Err(e) = fs::create_dir_all(&dir) {
        // Pas de fichier possible : les lignes restent en mémoire (bornées), stderr en développement.
        log::warn!("journal : dossier {} : {e}", dir.display());
        return;
    }
    let mut sink = LOGGER.sink.lock().unwrap_or_else(PoisonError::into_inner);
    sink.dir = Some(dir);
    for line in std::mem::take(&mut sink.pending) {
        sink.write(&line);
    }
    if let Some(f) = sink.file.as_mut() {
        let _ = f.flush();
    }
}

/// Journalise la panique (message, emplacement, pile d'appels) puis laisse le comportement par défaut.
fn install_panic_hook() {
    let previous = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        let payload = info.payload();
        let message = payload
            .downcast_ref::<&str>()
            .map(|s| (*s).to_owned())
            .or_else(|| payload.downcast_ref::<String>().cloned())
            .unwrap_or_else(|| "(message non textuel)".into());
        let location = info
            .location()
            .map(|l| format!("{}:{}:{}", l.file(), l.line(), l.column()))
            .unwrap_or_else(|| "emplacement inconnu".into());
        let thread = std::thread::current();
        let thread = thread.name().unwrap_or("sans nom");
        let backtrace = std::backtrace::Backtrace::force_capture();
        // Le verrou du journal peut être tenu par ce fil (panique pendant une écriture) : on n'insiste pas.
        if let Ok(mut sink) = LOGGER.sink.try_lock() {
            let line = format_line(
                SystemTime::now(),
                Level::Error,
                "promptshot_lib::panique",
                &format!("fil « {thread} » : {message} ({location})\n{backtrace}"),
            );
            sink.write(&line);
            if let Some(f) = sink.file.as_mut() {
                let _ = f.flush();
            }
        }
        previous(info);
    }));
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    #[test]
    fn horodatage_utc() {
        let at = UNIX_EPOCH + Duration::from_millis(1_797_496_205_123);
        let line = format_line(at, Level::Info, "promptshot_lib::capture", "ok");
        assert_eq!(line, "2026-12-17T08:30:05.123Z INFO  capture ok\n");
        assert_eq!(civil_from_days(0), (1970, 1, 1));
        assert_eq!(civil_from_days(11_016), (2000, 2, 29));
    }

    #[test]
    fn filtre_par_cible() {
        assert!(enabled_for("promptshot_lib::quick", Level::Info));
        assert!(!enabled_for("promptshot_lib::quick", Level::Trace));
        assert!(enabled_for("tao::platform", Level::Warn));
        assert!(!enabled_for("tao::platform", Level::Info));
    }

    #[test]
    fn rotation_bornee() {
        let dir = tempfile::tempdir().unwrap();
        let mut sink = Sink { dir: None, file: None, size: 0, pending: Vec::new() };
        sink.write("avant\n");
        assert_eq!(sink.pending.len(), 1);
        sink.dir = Some(dir.path().to_path_buf());
        for line in std::mem::take(&mut sink.pending) {
            sink.write(&line);
        }
        let big = "x".repeat(400 * 1024) + "\n";
        for _ in 0..12 {
            sink.write(&big);
        }
        drop(sink);
        let files: Vec<_> = fs::read_dir(dir.path()).unwrap().map(|e| e.unwrap().path()).collect();
        assert_eq!(files.len(), KEEP);
        for f in &files {
            assert!(fs::metadata(f).unwrap().len() <= MAX_BYTES);
        }
    }
}
