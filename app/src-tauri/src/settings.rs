//! Versioned local preferences. No screen access; startup integration is explicit (see app/archive/v1/DECISIONS_REGLAGES.md).
use serde::{Deserialize, Serialize};
use std::{fs, path::Path, sync::Mutex, sync::RwLock};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

static WRITE_LOCK: Mutex<()> = Mutex::new(());
/// Raccourcis réservés auprès de Windows par PromptShot (transaction de set_settings).
static HELD: Mutex<Vec<Shortcut>> = Mutex::new(Vec::new());
/// Table lue au moment de l'appui : jamais tenue pendant un appel au moteur de raccourcis.
static DISPATCH: RwLock<Vec<(Shortcut, Action)>> = RwLock::new(Vec::new());
/// Raccourcis enregistrés dans les réglages mais refusés par Windows au démarrage (conflit).
static UNBOUND: Mutex<Vec<String>> = Mutex::new(Vec::new());
/// Raccourcis libérés le temps qu'un enregistreur de Réglages lise une combinaison.
static SUSPENDED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

#[derive(Default)]
pub struct RuntimeSettings(Mutex<Settings>);
/// No disk IO on the hotkey path: only the last successfully read/committed preferences.
pub fn snapshot(app: &AppHandle) -> Settings {
    app.state::<RuntimeSettings>().0.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone()
}
fn publish(app: &AppHandle, settings: &Settings) {
    *app.state::<RuntimeSettings>().0.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = settings.clone();
    crate::logging::check("événement « settings-changed »", app.emit("settings-changed", settings));
    crate::tray::refresh(app, settings);
    if let Some(w) = app.get_webview_window("settings") {
        // Mica suit le thème de la fenêtre, pas le CSS : on l'aligne sur le thème choisi.
        let _ = w.set_theme(window_theme(&settings.theme));
    }
}
fn window_theme(theme: &str) -> Option<tauri::Theme> {
    match theme {
        "dark" => Some(tauri::Theme::Dark),
        "light" => Some(tauri::Theme::Light),
        _ => None,
    }
}

pub fn report_error(error: &str) {
    log::error!("réglages : {error}");
    crate::dialogs::error("Réglages indisponibles", error);
}

/// Mica (Windows 11, build 22000+) sous la barre latérale des réglages ; ailleurs, fond opaque.
fn mica_supported() -> bool {
    windows_build() >= 22000
}
fn windows_build() -> u32 {
    use windows_sys::Win32::System::Registry::*;
    let mut data = [0u16; 16];
    let mut size = (data.len() * 2) as u32;
    let status = unsafe {
        RegGetValueW(
            HKEY_LOCAL_MACHINE,
            wide(r"SOFTWARE\Microsoft\Windows NT\CurrentVersion").as_ptr(),
            wide("CurrentBuildNumber").as_ptr(),
            RRF_RT_REG_SZ,
            std::ptr::null_mut(),
            data.as_mut_ptr().cast(),
            &mut size,
        )
    };
    if status != 0 {
        return 0;
    }
    String::from_utf16_lossy(&data[..(size as usize / 2).saturating_sub(1)])
        .trim()
        .parse()
        .unwrap_or(0)
}

pub fn show(app: &AppHandle) -> Result<(), String> {
    show_tab(app, None)
}
/// Ouvre les réglages ; `tab` (« shortcuts »…) n'est appliqué qu'à la création de la fenêtre.
pub fn show_tab(app: &AppHandle, tab: Option<&str>) -> Result<(), String> {
    let w = match app.get_webview_window("settings") {
        Some(w) => w,
        None => {
            let mica = mica_supported();
            let mut url = String::from("index.html?w=settings");
            if mica {
                url.push_str("&mica=1");
            }
            if let Some(tab) = tab {
                url.push_str("&tab=");
                url.push_str(tab);
            }
            let theme = snapshot(app).theme;
            let mut builder = tauri::WebviewWindowBuilder::new(app, "settings", tauri::WebviewUrl::App(url.into()))
                .title("PromptShot — Réglages")
                .inner_size(1040.0, 780.0)
                .min_inner_size(720.0, 560.0)
                .decorations(false)
                .transparent(true)
                .shadow(true)
                .visible(false)
                .theme(window_theme(&theme))
                .additional_browser_args(crate::WEBVIEW_ARGS);
            if mica {
                builder = builder.effects(
                    tauri::window::EffectsBuilder::new()
                        .effect(tauri::window::Effect::Mica)
                        .build(),
                );
            }
            // Fermer la fenêtre la détruit (aucun écouteur ne l'intercepte) : sa mémoire est rendue.
            builder.build().map_err(|e| e.to_string())?
        }
    };
    w.unminimize().map_err(|e| e.to_string())?;
    w.show().map_err(|e| e.to_string())?;
    w.set_focus().map_err(|e| e.to_string())
}
#[tauri::command]
pub async fn open_settings(app: AppHandle) -> Result<(), String> {
    show(&app)
}

#[tauri::command]
pub async fn choose_save_directory(directory: String) -> Result<Option<String>, String> {
    let mut dialog = rfd::AsyncFileDialog::new().set_title("Dossier d’enregistrement des captures");
    if !directory.is_empty() {
        dialog = dialog.set_directory(directory);
    }
    Ok(dialog
        .pick_folder()
        .await
        .map(|f| f.path().to_string_lossy().into_owned()))
}

/// Ouvre dans l'Explorateur le dossier des captures ou celui des réglages (« À propos »).
#[tauri::command]
pub fn open_folder(app: AppHandle, kind: String) -> Result<(), String> {
    let dir = match kind.as_str() {
        "captures" => std::path::PathBuf::from(get_settings(app.clone())?.save_directory),
        "config" => path(&app)?
            .parent()
            .ok_or("Dossier des réglages introuvable.")?
            .to_path_buf(),
        _ => return Err("Dossier inconnu.".into()),
    };
    fs::create_dir_all(&dir).map_err(|e| {
        log::warn!("réglages : ouvrir {} : {e}", dir.display());
        "Ce dossier n’est pas accessible.".to_string()
    })?;
    std::process::Command::new("explorer.exe")
        .arg(&dir)
        .spawn()
        .map(|_| ())
        .map_err(|e| {
            log::warn!("réglages : explorer : {e}");
            "L’Explorateur n’a pas pu s’ouvrir.".to_string()
        })
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Settings {
    pub version: u32,
    pub favorite_colors: Vec<String>,
    pub theme: String,
    pub launch_at_startup: bool,
    pub save_directory: String,
    pub image_format: String,
    /// Capture tout-en-un (historiquement le seul raccourci).
    pub area_shortcut: String,
    pub shortcut_area: String,
    pub shortcut_window: String,
    pub shortcut_screen: String,
    pub shortcut_timer: String,
    pub shortcut_scroll: String,
    /// S3 : « Copier du texte » (OCR direct vers le presse-papiers).
    pub shortcut_text: String,
    pub shortcut_history: String,
    pub show_magnifier: bool,
    pub show_crosshair: bool,
    /// C9 : son d'obturateur court à la capture effective.
    pub capture_sound: bool,
    pub timer_seconds: u32,
    pub quick_access_seconds: u32,
    pub quick_access_position: String,
    pub quick_access_size: String,
    pub editor_default_tool: String,
    pub editor_thickness: u32,
    pub welcome_shown: bool,
    /// Langue de la reconnaissance de texte : « auto » (première langue installée), « fr-FR » ou « en-US ».
    pub ocr_language: String,
    /// Fond appliqué à l'ouverture d'une nouvelle capture : « none » ou un identifiant de préréglage.
    pub default_background: String,
    /// Marge du fond par défaut, en pixels de sortie.
    pub default_background_padding: u32,
}
pub const OCR_LANGUAGES: [&str; 3] = ["auto", "fr-FR", "en-US"];
/// Identifiants stables des préréglages de fond (editor/model/backgroundPresets.ts).
pub const BACKGROUND_PRESETS: [&str; 20] = [
    "tide", "signal", "ember", "dawn", "lagoon", "iris", "flare", "mint", "graphite", "paper", "noir",
    "nuit-bleue", "nuit-rose", "braise", "glacier", "aube", "citron", "ocean", "prisme", "halo",
];
pub const BACKGROUND_PADDING_MAX: u32 = 512;
pub const EDITOR_TOOLS: [&str; 12] = [
    "arrow", "line", "rect", "rectFill", "ellipse", "text", "counter", "pencil", "highlighter", "blur",
    "pixelate", "spotlight",
];
impl Default for Settings {
    fn default() -> Self {
        Self {
            version: 1,
            favorite_colors: vec![],
            theme: "system".into(),
            launch_at_startup: false,
            save_directory: String::new(),
            image_format: "png".into(),
            area_shortcut: "Ctrl+Shift+S".into(),
            shortcut_area: String::new(),
            shortcut_window: String::new(),
            shortcut_screen: String::new(),
            shortcut_timer: String::new(),
            shortcut_scroll: String::new(),
            shortcut_text: String::new(),
            shortcut_history: String::new(),
            show_magnifier: true,
            show_crosshair: true,
            capture_sound: true,
            timer_seconds: 3,
            quick_access_seconds: 8,
            quick_access_position: "bottom-left".into(),
            quick_access_size: "medium".into(),
            editor_default_tool: "rect".into(),
            editor_thickness: 4,
            welcome_shown: false,
            ocr_language: "auto".into(),
            default_background: "none".into(),
            default_background_padding: 64,
        }
    }
}

/// Action déclenchée par un raccourci global.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Action {
    AllInOne,
    Area,
    Window,
    Screen,
    Timer,
    Scroll,
    Text,
    History,
}
impl Settings {
    /// Raccourcis non vides, dans l'ordre des réglages.
    pub fn bindings(&self) -> Vec<(&str, Action)> {
        [
            (self.area_shortcut.as_str(), Action::AllInOne),
            (self.shortcut_area.as_str(), Action::Area),
            (self.shortcut_window.as_str(), Action::Window),
            (self.shortcut_screen.as_str(), Action::Screen),
            (self.shortcut_timer.as_str(), Action::Timer),
            (self.shortcut_scroll.as_str(), Action::Scroll),
            (self.shortcut_text.as_str(), Action::Text),
            (self.shortcut_history.as_str(), Action::History),
        ]
        .into_iter()
        .filter(|(s, _)| !s.is_empty())
        .collect()
    }
    pub fn validate(&self) -> Result<(), String> {
        if self.favorite_colors.len() > 64
            || self
                .favorite_colors
                .iter()
                .enumerate()
                .any(|(i, c)| !valid_color(c) || self.favorite_colors[..i].contains(c))
        {
            return Err("Couleurs favorites illisibles.".into());
        }
        if self.version != 1
            || !["dark", "light", "system"].contains(&self.theme.as_str())
            || !["png", "jpg"].contains(&self.image_format.as_str())
            || !["bottom-left", "bottom-right"].contains(&self.quick_access_position.as_str())
            || !["small", "medium", "large"].contains(&self.quick_access_size.as_str())
            || !EDITOR_TOOLS.contains(&self.editor_default_tool.as_str())
            || !(1..=60).contains(&self.timer_seconds)
            || !(1..=32).contains(&self.editor_thickness)
            || self.quick_access_seconds > 300
            || !OCR_LANGUAGES.contains(&self.ocr_language.as_str())
            || (self.default_background != "none"
                && !BACKGROUND_PRESETS.contains(&self.default_background.as_str()))
            || self.default_background_padding > BACKGROUND_PADDING_MAX
        {
            return Err("Un réglage a une valeur inattendue.".into());
        }
        if self.area_shortcut.is_empty() {
            return Err("La capture tout-en-un doit garder un raccourci.".into());
        }
        let bindings = self.bindings();
        for (i, (shortcut, _)) in bindings.iter().enumerate() {
            if !valid_shortcut(shortcut) {
                return Err(format!(
                    "Raccourci « {} » refusé : utilisez Ctrl, Alt ou Maj avec une lettre, un chiffre, F1 à F24 ou Impr. écran.",
                    shortcut_label(shortcut)
                ));
            }
            if bindings[..i].iter().any(|(other, _)| other == shortcut) {
                return Err(format!(
                    "{} est attribué à deux actions.",
                    shortcut_label(shortcut)
                ));
            }
        }
        // Axe 2 : chemin absolu ordinaire seulement, jamais un espace de noms de périphérique Win32
        // (\\.\, \\?\, \??\). Les partages UNC (\\serveur\partage) restent acceptés.
        if self.save_directory.contains('\0')
            || (!self.save_directory.is_empty()
                && (!Path::new(&self.save_directory).is_absolute() || is_device_path(&self.save_directory)))
        {
            return Err("Choisissez un dossier sur ce PC.".into());
        }
        Ok(())
    }
}
/// Préfixes d'espace de noms de périphérique Win32 (barres obliques dans les deux sens).
fn is_device_path(value: &str) -> bool {
    let v = value.replace('/', "\\");
    [r"\\.\", r"\\?\", r"\??\"].iter().any(|p| v.starts_with(p)) || v == r"\\." || v == r"\\?"
}
/// Dossier d'enregistrement utilisable sans rien créer : il existe et c'est un dossier, ou bien son plus
/// proche ancêtre existant est un dossier (create_dir_all pourra le créer au premier enregistrement).
fn check_save_directory(dir: &Path) -> Result<(), String> {
    let usable = match fs::metadata(dir) {
        Ok(m) => m.is_dir(),
        Err(_) => dir.ancestors().skip(1).find(|a| a.exists()).is_some_and(Path::is_dir),
    };
    if usable { Ok(()) } else { Err("Ce dossier est introuvable et ne peut pas être créé.".into()) }
}
/// Forme canonique attendue : modificateurs Ctrl, Alt, Shift (sans doublon), puis une touche
/// A–Z, 0–9, F1–F24 ou PrintScreen. Un modificateur est requis sauf pour PrintScreen et F13–F24.
pub(crate) fn valid_shortcut(value: &str) -> bool {
    let parts: Vec<_> = value.split('+').collect();
    let key = parts.last().copied().unwrap_or("");
    let function = key
        .strip_prefix('F')
        .and_then(|v| v.parse::<u8>().ok())
        .filter(|n| (1..=24).contains(n) && key == format!("F{n}"));
    let valid_key = (key.len() == 1
        && key
            .bytes()
            .all(|c| c.is_ascii_uppercase() || c.is_ascii_digit()))
        || function.is_some()
        || key == "PrintScreen";
    let standalone = key == "PrintScreen" || function.is_some_and(|n| n >= 13);
    let modifiers = &parts[..parts.len().saturating_sub(1)];
    valid_key
        && (!modifiers.is_empty() || standalone)
        && modifiers.iter().all(|p| ["Ctrl", "Alt", "Shift"].contains(p))
        && modifiers
            .iter()
            .enumerate()
            .all(|(i, p)| !modifiers[..i].contains(p))
}
/// « Ctrl + Maj + S » : vocabulaire français des réglages.
pub(crate) fn shortcut_label(value: &str) -> String {
    value
        .split('+')
        .map(|p| match p {
            "Shift" => "Maj",
            "PrintScreen" => "Impr. écran",
            other => other,
        })
        .collect::<Vec<_>>()
        .join(" + ")
}

pub(crate) fn valid_color(c: &str) -> bool {
    c.len() == 7
        && c.starts_with('#')
        && c.as_bytes()[1..]
            .iter()
            .all(|b| b.is_ascii_digit() || (b'A'..=b'F').contains(b))
}
fn decode(text: &str) -> Result<Settings, String> {
    let mut value: serde_json::Value =
        serde_json::from_str(text).map_err(|_| "Fichier de réglages illisible.".to_string())?;
    let object = value.as_object_mut().ok_or("Fichier de réglages illisible.")?;
    let version = match object.get("version") {
        None => 0,
        Some(v) => v.as_u64().ok_or("Fichier de réglages illisible.")?,
    };
    if version > 1 {
        return Err("Ces réglages viennent d’une version plus récente de PromptShot ; ils sont conservés tels quels.".into());
    }
    object.insert("version".into(), 1.into());
    let defaults = serde_json::to_value(Settings::default()).unwrap();
    for (key, val) in defaults.as_object().unwrap() {
        object.entry(key.clone()).or_insert_with(|| val.clone());
    }
    let s: Settings =
        serde_json::from_value(value).map_err(|_| "Fichier de réglages illisible.".to_string())?;
    s.validate()?;
    Ok(s)
}
fn io_error(context: &str, e: impl std::fmt::Display) -> String {
    log::error!("réglages : {context} : {e}");
    format!("{context} : le fichier de réglages n’est pas accessible.")
}
fn load(path: &Path) -> Result<Settings, String> {
    match fs::read_to_string(path) {
        Ok(text) => decode(&text),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Settings::default()),
        Err(e) => Err(io_error("Lecture impossible", e)),
    }
}
fn save(path: &Path, settings: &Settings) -> Result<(), String> {
    settings.validate()?;
    fs::create_dir_all(path.parent().ok_or("Dossier de configuration absent")?)
        .map_err(|e| io_error("Enregistrement impossible", e))?;
    let tmp = path.with_extension("json.tmp");
    let bytes = serde_json::to_vec_pretty(settings).map_err(|e| e.to_string())?;
    use std::io::Write;
    let mut file = fs::File::create(&tmp).map_err(|e| io_error("Enregistrement impossible", e))?;
    file.write_all(&bytes)
        .and_then(|_| file.sync_all())
        .map_err(|e| io_error("Enregistrement impossible", e))?;
    drop(file);
    fs::rename(&tmp, path).map_err(|e| io_error("Enregistrement impossible", e))
}
// Caller owns WRITE_LOCK: patch current disk state rather than an editor's stale snapshot.
fn update_favorite(path: &Path, color: &str, present: bool) -> Result<Settings, String> {
    if !valid_color(color) {
        return Err("Couleur invalide".into());
    }
    patch(path, |s| {
        s.favorite_colors.retain(|c| c != color || present);
        if present && !s.favorite_colors.iter().any(|c| c == color) {
            s.favorite_colors.push(color.into());
        }
    })
}
/// Modifie un champ sur l'état disque courant (jamais sur une copie périmée), puis relit.
fn patch(path: &Path, change: impl FnOnce(&mut Settings)) -> Result<Settings, String> {
    let mut s = load(path)?;
    change(&mut s);
    save(path, &s)?;
    let saved = load(path)?;
    if saved != s {
        return Err("La relecture des réglages diffère de la sauvegarde.".into());
    }
    Ok(saved)
}
#[tauri::command]
pub fn set_favorite_color(
    app: AppHandle,
    color: String,
    present: bool,
) -> Result<Vec<String>, String> {
    let _lock = WRITE_LOCK.lock().map_err(|e| e.to_string())?;
    update_favorite(&path(&app)?, &color, present)?;
    let settings = get_settings(app.clone())?;
    publish(&app, &settings);
    Ok(settings.favorite_colors)
}
/// Carte d'accueil présentée : l'indicateur ne redescend jamais (cf. set_settings).
pub fn mark_welcome_shown(app: &AppHandle) -> Result<(), String> {
    let _lock = WRITE_LOCK.lock().map_err(|e| e.to_string())?;
    patch(&path(app)?, |s| s.welcome_shown = true)?;
    let settings = get_settings(app.clone())?;
    publish(app, &settings);
    Ok(())
}
fn path(app: &AppHandle) -> Result<std::path::PathBuf, String> {
    // Bancs de test : réglages isolés, jamais ceux de l'utilisateur.
    if let Ok(dir) = crate::qa::var("PROMPTSHOT_CONFIG_DIR") {
        return Ok(std::path::PathBuf::from(dir).join("settings.json"));
    }
    Ok(app
        .path()
        .app_config_dir()
        .map_err(|e| e.to_string())?
        .join("settings.json"))
}
#[tauri::command]
pub fn get_settings(app: AppHandle) -> Result<Settings, String> {
    let mut s = load(&path(&app)?)?;
    if s.save_directory.is_empty() {
        s.save_directory = app
            .path()
            .picture_dir()
            .map_err(|e| e.to_string())?
            .join("PromptShot")
            .to_string_lossy()
            .into_owned();
    }
    Ok(s)
}
/// Call once from setup. Each shortcut is reserved independently: a conflict on one of them
/// never disables the others. Returns the shortcuts Windows refused (shown in Réglages).
pub fn initialize(app: &AppHandle) -> Result<Vec<String>, String> {
    let s = get_settings(app.clone())?;
    *app.state::<RuntimeSettings>().0.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = s.clone();
    let mut held = HELD.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    let mut dispatch = Vec::new();
    let mut refused = Vec::new();
    for (value, action) in s.bindings() {
        match value.parse::<Shortcut>() {
            Ok(shortcut) if reserve(app, shortcut).is_ok() => {
                held.push(shortcut);
                dispatch.push((shortcut, action));
            }
            _ => refused.push(value.to_owned()),
        }
    }
    *DISPATCH.write().unwrap_or_else(std::sync::PoisonError::into_inner) = dispatch;
    *UNBOUND.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = refused.clone();
    Ok(refused)
}
fn reserve(app: &AppHandle, shortcut: Shortcut) -> Result<(), String> {
    app.global_shortcut()
        .on_shortcut(shortcut, |app, shortcut, event| {
            // Only this callback dispatches. No plugin-wide handler, including for the default.
            if event.state() == ShortcutState::Pressed {
                let action = DISPATCH
                    .read()
                    .unwrap_or_else(std::sync::PoisonError::into_inner)
                    .iter()
                    .find(|(s, _)| s == shortcut)
                    .map(|(_, a)| *a);
                if let Some(action) = action {
                    run(app, action);
                }
            }
        })
        .map_err(|e| {
            log::warn!("raccourci {shortcut:?} : {e}");
            "conflict".to_string()
        })
}
fn release(app: &AppHandle, shortcut: Shortcut) -> Result<(), String> {
    app.global_shortcut().unregister(shortcut).map_err(|e| {
        log::warn!("raccourci {shortcut:?} (libération) : {e}");
        "release".to_string()
    })
}
fn run(app: &AppHandle, action: Action) {
    use crate::capture::{trigger, Mode};
    match action {
        Action::AllInOne => crate::capture::trigger_all_in_one(app, 0),
        Action::Area => trigger(app, Mode::Area, 0),
        Action::Window => trigger(app, Mode::Window, 0),
        Action::Screen => trigger(app, Mode::Screen, 0),
        Action::Timer => trigger(app, Mode::Timer, 0),
        Action::Scroll => trigger(app, Mode::Scroll, 0),
        Action::Text => crate::capture::trigger_all_in_one_with(app, crate::capture::AioStart::Text, 0),
        Action::History => {
            if let Err(e) = crate::history_window::show(app) {
                log::warn!("historique : {e}");
            }
        }
    }
}
/// Applique l'ensemble des raccourcis de `next` : réserve d'abord les nouveaux (rien n'est
/// libéré si l'un est refusé), puis libère ceux qui ne servent plus. Un raccourci qui change
/// seulement d'action n'est pas re-réservé : la table de dispatch suffit.
fn activate_shortcuts(app: &AppHandle, next: &Settings) -> Result<(), String> {
    resume_shortcuts(app);
    let mut desired = Vec::new();
    for (value, action) in next.bindings() {
        let shortcut: Shortcut = value
            .parse()
            .map_err(|_| format!("Raccourci {} non reconnu.", shortcut_label(value)))?;
        desired.push((value.to_owned(), shortcut, action));
    }
    let mut held = HELD.lock().map_err(|e| e.to_string())?;
    let wanted: Vec<Shortcut> = desired.iter().map(|(_, s, _)| *s).collect();
    transition(
        &mut held,
        &wanted,
        |s| {
            reserve(app, s).map_err(|_| {
                let label = desired
                    .iter()
                    .find(|(_, d, _)| *d == s)
                    .map(|(v, _, _)| shortcut_label(v))
                    .unwrap_or_default();
                format!("{label} est déjà utilisé par Windows ou par une autre application.")
            })
        },
        |s| release(app, s),
    )?;
    *DISPATCH.write().unwrap_or_else(std::sync::PoisonError::into_inner) =
        desired.iter().map(|(_, s, a)| (*s, *a)).collect();
    UNBOUND.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clear();
    Ok(())
}
fn transition(
    held: &mut Vec<Shortcut>,
    wanted: &[Shortcut],
    mut reserve: impl FnMut(Shortcut) -> Result<(), String>,
    mut release: impl FnMut(Shortcut) -> Result<(), String>,
) -> Result<(), String> {
    let mut added = Vec::new();
    for s in wanted.iter().filter(|s| !held.contains(s)) {
        if let Err(e) = reserve(*s) {
            for undo in added {
                let _ = release(undo);
            }
            return Err(e);
        }
        added.push(*s);
    }
    held.extend(added);
    // A failed release keeps the shortcut held (inert: no dispatch entry) so it is retried later.
    held.retain(|s| wanted.contains(s) || release(*s).is_err());
    Ok(())
}
/// Pendant la saisie d'un raccourci, ceux de PromptShot sont libérés (sinon Windows intercepte
/// la combinaison avant la fenêtre). Toujours rétablis : fin de saisie, sauvegarde ou fermeture.
#[tauri::command]
pub fn suspend_shortcuts(app: AppHandle, suspend: bool) -> Result<(), String> {
    if suspend {
        let held = HELD.lock().map_err(|e| e.to_string())?;
        if !SUSPENDED.swap(true, std::sync::atomic::Ordering::SeqCst) {
            for s in held.iter() {
                let _ = release(&app, *s);
            }
        }
        Ok(())
    } else {
        resume_shortcuts(&app);
        Ok(())
    }
}
pub fn resume_shortcuts(app: &AppHandle) {
    let mut held = HELD.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    if !SUSPENDED.swap(false, std::sync::atomic::Ordering::SeqCst) {
        return;
    }
    let mut refused = Vec::new();
    held.retain(|s| {
        let ok = reserve(app, *s).is_ok();
        if !ok {
            refused.push(*s);
        }
        ok
    });
    if !refused.is_empty() {
        let dispatch = DISPATCH.read().unwrap_or_else(std::sync::PoisonError::into_inner);
        let settings = snapshot(app);
        let mut unbound = UNBOUND.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        for (value, _) in settings.bindings() {
            if let Ok(s) = value.parse::<Shortcut>() {
                if refused.contains(&s) && dispatch.iter().any(|(d, _)| *d == s) {
                    unbound.push(value.to_owned());
                }
            }
        }
    }
}
/// « Ouvrir l'historique » depuis les Réglages (création sur le fil principal, comme le menu).
#[tauri::command]
pub fn open_history(app: AppHandle) -> Result<(), String> {
    let handle = app.clone();
    app.run_on_main_thread(move || {
        if let Err(e) = crate::history_window::show(&handle) {
            log::warn!("historique : {e}");
        }
    })
    .map_err(|e| e.to_string())
}
/// État d'une combinaison pour l'enregistreur : « ours » (déjà à PromptShot), « free » ou « taken ».
#[tauri::command]
pub fn check_shortcut(app: AppHandle, value: String) -> Result<String, String> {
    if !valid_shortcut(&value) {
        return Err("Combinaison non prise en charge.".into());
    }
    let shortcut: Shortcut = value.parse().map_err(|_| "Combinaison non prise en charge.".to_string())?;
    if HELD.lock().map_err(|e| e.to_string())?.contains(&shortcut) {
        return Ok("ours".into());
    }
    match app.global_shortcut().register(shortcut) {
        Ok(()) => {
            let _ = app.global_shortcut().unregister(shortcut);
            Ok("free".into())
        }
        Err(_) => Ok("taken".into()),
    }
}
/// Raccourcis des réglages que Windows a refusés au démarrage (badge « Conflit »).
#[tauri::command]
pub fn shortcut_conflicts() -> Vec<String> {
    UNBOUND.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone()
}
#[derive(Clone, Debug, PartialEq)]
struct StartupValue {
    kind: u32,
    bytes: Vec<u8>,
}
struct StartupChange {
    previous: Option<StartupValue>,
    command: StartupValue,
    enabled: bool,
}
impl StartupChange {
    fn target(&self, enabled: bool) -> Option<&StartupValue> {
        if enabled != self.enabled {
            self.previous.as_ref()
        } else if enabled {
            Some(&self.command)
        } else {
            None
        }
    }
    fn prepare(enabled: bool) -> Result<Self, String> {
        let previous = read_startup()?;
        let exe = std::env::current_exe().map_err(|e| e.to_string())?;
        let bytes = format!("\"{}\"", exe.display())
            .encode_utf16()
            .chain(Some(0))
            .flat_map(u16::to_le_bytes)
            .collect();
        Ok(Self {
            previous,
            command: StartupValue {
                kind: windows_sys::Win32::System::Registry::REG_SZ,
                bytes,
            },
            enabled,
        })
    }
}
fn wide(value: &str) -> Vec<u16> {
    value.encode_utf16().chain(Some(0)).collect()
}
fn read_startup() -> Result<Option<StartupValue>, String> {
    use windows_sys::Win32::{
        Foundation::{ERROR_FILE_NOT_FOUND, ERROR_SUCCESS},
        System::Registry::*,
    };
    unsafe {
        let mut key = std::ptr::null_mut();
        let status = RegOpenKeyExW(
            HKEY_CURRENT_USER,
            wide(r"Software\Microsoft\Windows\CurrentVersion\Run").as_ptr(),
            0,
            KEY_QUERY_VALUE,
            &mut key,
        );
        if status == ERROR_FILE_NOT_FOUND {
            return Ok(None);
        }
        if status != ERROR_SUCCESS {
            return Err(format!("Lecture du démarrage Windows : {status}"));
        }
        let result = (|| {
            let name = wide("PromptShot");
            let mut kind = 0;
            let mut size = 0;
            let status = RegQueryValueExW(
                key,
                name.as_ptr(),
                std::ptr::null(),
                &mut kind,
                std::ptr::null_mut(),
                &mut size,
            );
            if status == ERROR_FILE_NOT_FOUND {
                return Ok(None);
            }
            if status != ERROR_SUCCESS {
                return Err(format!("Lecture du démarrage Windows : {status}"));
            }
            if size > 1_048_576 {
                return Err("Entrée de démarrage Windows trop volumineuse".into());
            }
            let mut bytes = vec![0; size as usize];
            let status = RegQueryValueExW(
                key,
                name.as_ptr(),
                std::ptr::null(),
                &mut kind,
                bytes.as_mut_ptr(),
                &mut size,
            );
            if status != ERROR_SUCCESS {
                return Err(format!("Lecture du démarrage Windows : {status}"));
            }
            bytes.truncate(size as usize);
            Ok(Some(StartupValue { kind, bytes }))
        })();
        RegCloseKey(key);
        result
    }
}
fn write_startup(value: Option<&StartupValue>) -> Result<(), String> {
    use windows_sys::Win32::{
        Foundation::{ERROR_FILE_NOT_FOUND, ERROR_SUCCESS},
        System::Registry::*,
    };
    unsafe {
        let mut key = std::ptr::null_mut();
        let status = RegCreateKeyExW(
            HKEY_CURRENT_USER,
            wide(r"Software\Microsoft\Windows\CurrentVersion\Run").as_ptr(),
            0,
            std::ptr::null(),
            0,
            KEY_SET_VALUE,
            std::ptr::null(),
            &mut key,
            std::ptr::null_mut(),
        );
        if status != ERROR_SUCCESS {
            return Err(format!("Démarrage Windows : {status}"));
        }
        let name = wide("PromptShot");
        let status = match value {
            Some(value) => RegSetValueExW(
                key,
                name.as_ptr(),
                0,
                value.kind,
                value.bytes.as_ptr(),
                value.bytes.len() as u32,
            ),
            None => RegDeleteValueW(key, name.as_ptr()),
        };
        RegCloseKey(key);
        if status != ERROR_SUCCESS && !(value.is_none() && status == ERROR_FILE_NOT_FOUND) {
            return Err(format!("Démarrage Windows : {status}"));
        }
    }
    if read_startup()?.as_ref() != value {
        return Err("Relecture du démarrage Windows différente".into());
    }
    Ok(())
}
#[tauri::command]
pub fn set_settings(app: AppHandle, mut settings: Settings) -> Result<Settings, String> {
    let _lock = WRITE_LOCK.lock().map_err(|e| e.to_string())?;
    settings.validate()?;
    let old = get_settings(app.clone())?;
    // Favorites are patched exclusively by set_favorite_color, never overwritten by a stale settings form.
    settings.favorite_colors = old.favorite_colors.clone();
    // The welcome flag only ever goes up (mark_welcome_shown may run while the form is open).
    settings.welcome_shown |= old.welcome_shown;
    // Un dossier changé doit exister ou pouvoir être créé ; un dossier inchangé (clé USB débranchée…)
    // ne bloque pas l'enregistrement des autres réglages.
    if !settings.save_directory.is_empty() && settings.save_directory != old.save_directory {
        check_save_directory(Path::new(&settings.save_directory))?;
    }
    if settings.save_directory.is_empty() {
        settings.save_directory = app
            .path()
            .picture_dir()
            .map_err(|e| e.to_string())?
            .join("PromptShot")
            .to_string_lossy()
            .into_owned();
    }
    // Snapshot the exact previous Run value (including type/absence), not just a possibly stale preference.
    let startup = if settings.launch_at_startup != old.launch_at_startup {
        Some(StartupChange::prepare(settings.launch_at_startup).map_err(startup_error)?)
    } else {
        None
    };
    let settings = commit_with_effects(
        &old,
        &settings,
        |s| activate_shortcuts(&app, s),
        |enabled| {
            write_startup(
                startup
                    .as_ref()
                    .ok_or("Transaction démarrage absente")?
                    .target(enabled),
            )
            .map_err(startup_error)
        },
        |s| {
            let path = path(&app)?;
            save(&path, s)?;
            let saved = load(&path)?;
            if saved != *s {
                return Err("La relecture des réglages diffère de la sauvegarde.".into());
            }
            Ok(saved)
        },
    )?;
    publish(&app, &settings);
    Ok(settings)
}

fn startup_error(e: String) -> String {
    log::warn!("réglages : démarrage Windows : {e}");
    "Windows a refusé de modifier le lancement au démarrage.".into()
}

// The production transaction, exercised without ever registering a shortcut or touching HKCU.
fn commit_with_effects(
    old: &Settings,
    next: &Settings,
    mut shortcut: impl FnMut(&Settings) -> Result<(), String>,
    mut startup: impl FnMut(bool) -> Result<(), String>,
    persist: impl FnOnce(&Settings) -> Result<Settings, String>,
) -> Result<Settings, String> {
    next.validate()?;
    let sc_changed = old.bindings() != next.bindings();
    let startup_changed = old.launch_at_startup != next.launch_at_startup;
    if sc_changed {
        shortcut(next)?;
    }
    let result = (|| {
        if startup_changed {
            startup(next.launch_at_startup)?;
        }
        persist(next)
    })();
    if let Err(e) = result {
        let sc = if sc_changed {
            shortcut(old)
        } else {
            Ok(())
        };
        let boot = if startup_changed {
            startup(old.launch_at_startup)
        } else {
            Ok(())
        };
        // Technical rollback details go to the log; the user gets the cause only.
        log::error!("réglages : annulation après « {e} » ; raccourcis : {sc:?}, démarrage : {boot:?}");
        return Err(match (sc, boot) {
            (Ok(()), Ok(())) => e,
            _ => format!("{e} Redémarrez PromptShot pour rétablir l’état précédent."),
        });
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn favorites_are_validated_and_migrated() {
        assert_eq!(
            serde_json::to_value(decode("{}").unwrap()).unwrap()["favoriteColors"],
            serde_json::json!([])
        );
        assert!(decode(r##"{"favoriteColors":["#123456","#ABCDEF"]}"##).is_ok());
        for value in [
            serde_json::json!(["red"]),
            serde_json::json!(["#123456", "#123456"]),
            serde_json::json!(["#abcdef"]),
            serde_json::json!(null),
        ] {
            assert!(decode(&serde_json::json!({"favoriteColors":value}).to_string()).is_err());
        }
    }
    #[test]
    fn favorite_updates_roundtrip_without_replacing_other_preferences() {
        let dir =
            std::env::temp_dir().join(format!("promptshot-palette-test-{}", std::process::id()));
        let path = dir.join("settings.json");
        let mut s = Settings::default();
        s.theme = "light".into();
        save(&path, &s).unwrap();
        assert_eq!(
            update_favorite(&path, "#123456", true)
                .unwrap()
                .favorite_colors,
            vec!["#123456"]
        );
        update_favorite(&path, "#123456", true).unwrap();
        update_favorite(&path, "#ABCDEF", true).unwrap();
        assert_eq!(load(&path).unwrap().theme, "light");
        assert_eq!(
            update_favorite(&path, "#123456", false)
                .unwrap()
                .favorite_colors,
            vec!["#ABCDEF"]
        );
        assert!(update_favorite(&path, "red", true).is_err());
        assert_eq!(load(&path).unwrap().favorite_colors, vec!["#ABCDEF"]);
        fs::remove_dir_all(dir).unwrap();
    }
    #[test]
    fn transaction_rolls_back_runtime_after_disk_failure() {
        use std::cell::RefCell;
        let calls = RefCell::new(Vec::new());
        let old = Settings::default();
        let mut next = old.clone();
        next.area_shortcut = "Alt+F9".into();
        next.launch_at_startup = true;
        let result = commit_with_effects(
            &old,
            &next,
            |s| {
                calls.borrow_mut().push(format!("shortcut:{}", s.area_shortcut));
                Ok(())
            },
            |s| {
                calls.borrow_mut().push(format!("startup:{s}"));
                Ok(())
            },
            |_| Err("SYNTH disk denied".into()),
        );
        assert!(result.unwrap_err().contains("SYNTH disk denied"));
        assert_eq!(
            *calls.borrow(),
            vec![
                "shortcut:Alt+F9",
                "startup:true",
                "shortcut:Ctrl+Shift+S",
                "startup:false"
            ]
        );
    }
    #[test]
    fn theme_only_save_never_touches_startup_or_shortcut() {
        let old = Settings::default();
        let mut next = old.clone();
        next.theme = "light".into();
        assert_eq!(
            commit_with_effects(
                &old,
                &next,
                |_| panic!("shortcut touched"),
                |_| panic!("registry touched"),
                |s| Ok(s.clone())
            )
            .unwrap(),
            next
        );
    }
    #[test]
    fn shortcut_transition_keeps_old_set_on_conflict_and_never_releases_first() {
        use std::cell::RefCell;
        let old: Shortcut = "Ctrl+Shift+S".parse().unwrap();
        let next: Shortcut = "Alt+F9".parse().unwrap();
        let extra: Shortcut = "Ctrl+Alt+H".parse().unwrap();
        let mut held = vec![old];
        let calls = RefCell::new(Vec::new());
        // The second new shortcut is refused: the first is released again, the old one kept.
        assert!(transition(
            &mut held,
            &[next, extra],
            |s| {
                calls.borrow_mut().push(("reserve", s));
                if s == extra { Err("SYNTH conflict".into()) } else { Ok(()) }
            },
            |s| {
                calls.borrow_mut().push(("release", s));
                Ok(())
            }
        )
        .is_err());
        assert_eq!(held, vec![old]);
        assert_eq!(
            *calls.borrow(),
            vec![("reserve", next), ("reserve", extra), ("release", next)]
        );
        // Success: reserve the new ones before releasing the old one.
        calls.borrow_mut().clear();
        transition(
            &mut held,
            &[next, extra],
            |s| {
                calls.borrow_mut().push(("reserve", s));
                Ok(())
            },
            |s| {
                calls.borrow_mut().push(("release", s));
                Ok(())
            },
        )
        .unwrap();
        assert_eq!(held, vec![next, extra]);
        assert_eq!(
            *calls.borrow(),
            vec![("reserve", next), ("reserve", extra), ("release", old)]
        );
    }
    #[test]
    fn shortcut_transition_keeps_held_shortcuts_and_retries_failed_releases() {
        let a: Shortcut = "Ctrl+Shift+S".parse().unwrap();
        let b: Shortcut = "Alt+F9".parse().unwrap();
        let mut held = vec![a, b];
        // Moving a shortcut between actions needs no reservation at all.
        transition(&mut held, &[b, a], |_| panic!("already held"), |_| panic!("still wanted")).unwrap();
        assert_eq!(held, vec![a, b]);
        // A release failure keeps it held (inert) instead of failing the transaction.
        transition(&mut held, &[a], |_| panic!("already held"), |_| Err("SYNTH busy".into())).unwrap();
        assert_eq!(held, vec![a, b]);
        transition(&mut held, &[a], |_| panic!("already held"), |_| Ok(())).unwrap();
        assert_eq!(held, vec![a]);
    }
    #[test]
    fn save_directory_refuses_device_and_relative_paths_but_keeps_unc() {
        let mut s = Settings::default();
        for ok in ["", r"C:\Users\Moi\Images", r"\\serveur\partage\captures", "D:/Captures"] {
            s.save_directory = ok.into();
            assert!(s.validate().is_ok(), "{ok}");
        }
        for bad in [
            r"\\.\PhysicalDrive0", r"\\?\C:\Captures", r"\??\C:\Captures", "//./COM1", "//?/C:/x", r"\\.",
            r"Captures", r"C:Captures", r"\Captures", "C:\\a\0b",
        ] {
            s.save_directory = bad.into();
            assert!(s.validate().is_err(), "{bad}");
        }
    }
    #[test]
    fn save_directory_must_exist_or_be_creatable() {
        let root = tempfile::tempdir().unwrap();
        assert!(check_save_directory(root.path()).is_ok());
        assert!(check_save_directory(&root.path().join("a").join("b")).is_ok());
        let file = root.path().join("fichier");
        fs::write(&file, b"x").unwrap();
        assert!(check_save_directory(&file).is_err());
        assert!(check_save_directory(&file.join("dessous")).is_err());
        assert!(check_save_directory(Path::new(r"\\serveur-inexistant-promptshot\partage\x")).is_err());
    }
    #[test]
    fn shortcuts_are_validated_per_action_and_must_be_distinct() {
        let mut s = Settings::default();
        s.shortcut_window = "Ctrl+Alt+W".into();
        s.shortcut_history = "PrintScreen".into();
        s.shortcut_screen = "F13".into();
        assert!(s.validate().is_ok());
        assert_eq!(s.bindings().len(), 4);
        for bad in ["W", "F5", "Win+S", "Ctrl+Ctrl+S", "Ctrl+Shift+s", "Ctrl+Space"] {
            let mut t = s.clone();
            t.shortcut_area = bad.into();
            assert!(t.validate().is_err(), "{bad}");
        }
        let mut dup = s.clone();
        dup.shortcut_area = "Ctrl+Shift+S".into();
        assert!(dup.validate().unwrap_err().contains("Ctrl + Maj + S"));
        let mut none = s.clone();
        none.area_shortcut = String::new();
        assert!(none.validate().is_err());
        for valid in ["Ctrl+Shift+S", "Alt+F9", "PrintScreen", "Ctrl+PrintScreen", "F24"] {
            assert!(valid.parse::<Shortcut>().is_ok(), "{valid}");
        }
    }
    #[test]
    fn editor_defaults_and_welcome_flag_are_validated_and_migrated() {
        let s = decode(r#"{"theme":"light"}"#).unwrap();
        assert_eq!((s.editor_default_tool.as_str(), s.editor_thickness, s.welcome_shown), ("rect", 4, false));
        assert!(decode(r#"{"editorDefaultTool":"arrow","editorThickness":12,"welcomeShown":true}"#).is_ok());
        assert!(decode(r#"{"editorDefaultTool":"crop"}"#).is_err());
        assert!(decode(r#"{"editorThickness":0}"#).is_err());
        assert!(decode(r#"{"editorThickness":33}"#).is_err());
    }
    #[test]
    fn recognition_and_background_defaults_are_validated_and_migrated() {
        // Fichier antérieur à ces réglages : valeurs par défaut, rien d'autre ne change.
        let s = decode(r#"{"theme":"dark","editorThickness":9}"#).unwrap();
        assert_eq!(
            (s.ocr_language.as_str(), s.default_background.as_str(), s.default_background_padding),
            ("auto", "none", 64)
        );
        assert_eq!((s.theme.as_str(), s.editor_thickness), ("dark", 9));
        for ok in [
            r#"{"ocrLanguage":"fr-FR"}"#,
            r#"{"ocrLanguage":"en-US"}"#,
            r#"{"defaultBackground":"tide","defaultBackgroundPadding":0}"#,
            r#"{"defaultBackground":"nuit-bleue","defaultBackgroundPadding":512}"#,
        ] {
            assert!(decode(ok).is_ok(), "{ok}");
        }
        for bad in [
            r#"{"ocrLanguage":"de-DE"}"#,
            r#"{"ocrLanguage":""}"#,
            r#"{"defaultBackground":"Tide"}"#,
            r#"{"defaultBackground":"image"}"#,
            r#"{"defaultBackgroundPadding":513}"#,
            r#"{"defaultBackgroundPadding":-1}"#,
        ] {
            assert!(decode(bad).is_err(), "{bad}");
        }
        // Même liste que l'éditeur : chaque identifiant y est défini une fois.
        let presets = include_str!("../../src/editor/model/backgroundPresets.ts");
        for id in BACKGROUND_PRESETS {
            assert!(
                presets.contains(&format!("\n {id}:{{")) || presets.contains(&format!("\n '{id}':{{")),
                "{id}"
            );
        }
        assert_eq!(presets.matches(":{kind:").count(), BACKGROUND_PRESETS.len());
    }
    #[test]
    fn welcome_flag_patch_keeps_other_preferences() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        let mut s = Settings::default();
        s.theme = "dark".into();
        s.shortcut_window = "Ctrl+Alt+W".into();
        save(&path, &s).unwrap();
        let saved = patch(&path, |s| s.welcome_shown = true).unwrap();
        assert!(saved.welcome_shown);
        assert_eq!(saved.theme, "dark");
        assert_eq!(saved.shortcut_window, "Ctrl+Alt+W");
    }
    #[test]
    fn capture_sound_defaults_on_and_older_files_gain_it() {
        assert!(Settings::default().capture_sound);
        let mut old = serde_json::to_value(Settings::default()).unwrap();
        old.as_object_mut().unwrap().remove("captureSound");
        old.as_object_mut().unwrap().remove("shortcutText");
        let s = decode(&old.to_string()).unwrap();
        assert!(s.capture_sound);
        assert_eq!(s.shortcut_text, "");
        let mut off = Settings::default();
        off.capture_sound = false;
        off.shortcut_text = "Ctrl+Shift+T".into();
        let back = decode(&serde_json::to_string(&off).unwrap()).unwrap();
        assert!(!back.capture_sound);
        assert!(back.bindings().contains(&("Ctrl+Shift+T", Action::Text)));
    }
    #[test]
    fn shortcut_labels_use_french_vocabulary() {
        assert_eq!(shortcut_label("Ctrl+Shift+S"), "Ctrl + Maj + S");
        assert_eq!(shortcut_label("Alt+PrintScreen"), "Alt + Impr. écran");
    }
    #[test]
    fn only_a_shortcut_change_touches_the_shortcut_engine() {
        let old = Settings::default();
        let mut next = old.clone();
        next.shortcut_history = "Ctrl+Alt+H".into();
        let mut seen = Vec::new();
        commit_with_effects(&old, &next, |s| { seen.push(s.shortcut_history.clone()); Ok(()) }, |_| panic!("registry"), |s| Ok(s.clone())).unwrap();
        assert_eq!(seen, vec!["Ctrl+Alt+H"]);
    }
    #[test]
    fn capture_payload_consumes_saved_precision_and_timer() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        let mut settings = Settings::default();
        settings.show_magnifier = false;
        settings.show_crosshair = false;
        settings.timer_seconds = 17;
        save(&path, &settings).unwrap();
        let saved = load(&path).unwrap();
        let payload = crate::capture::start_payload(
            crate::capture::Mode::Area,
            1,
            serde_json::json!([]),
            &saved,
        );
        assert_eq!(payload["mode"], "area");
        assert_eq!(payload["active"], 1);
        assert_eq!(payload["showMagnifier"], false);
        assert_eq!(payload["showCrosshair"], false);
        let payload = crate::capture::start_payload(
            crate::capture::Mode::Timer,
            1,
            serde_json::json!([]),
            &saved,
        );
        assert_eq!(payload["seconds"], 17);
    }
    #[test]
    fn repeated_transitions_reserve_once_and_can_return_to_default() {
        use std::cell::RefCell;
        let custom: Shortcut = "Alt+F9".parse().unwrap();
        let default: Shortcut = "Ctrl+Shift+S".parse().unwrap();
        let calls = RefCell::new(Vec::new());
        let mut held = Vec::new();
        for requested in [custom, custom, default, default] {
            transition(
                &mut held,
                &[requested],
                |s| {
                    calls.borrow_mut().push(("reserve", s));
                    Ok(())
                },
                |s| {
                    calls.borrow_mut().push(("release", s));
                    Ok(())
                },
            )
            .unwrap();
        }
        assert_eq!(
            *calls.borrow(),
            vec![
                ("reserve", custom),
                ("reserve", default),
                ("release", custom)
            ]
        );
        assert_eq!(held, vec![default]);
    }
    #[test]
    fn failed_startup_is_reported_with_both_rollback_results() {
        let old = Settings::default();
        let mut next = old.clone();
        next.area_shortcut = "Alt+F9".into();
        next.launch_at_startup = true;
        let error = commit_with_effects(
            &old,
            &next,
            |s| {
                if s.area_shortcut == old.area_shortcut {
                    Err("SYNTH rollback shortcut".into())
                } else {
                    Ok(())
                }
            },
            |enabled| {
                if enabled {
                    Err("SYNTH registry denied".into())
                } else {
                    Err("SYNTH rollback startup".into())
                }
            },
            |_| panic!("disk must not be written"),
        )
        .unwrap_err();
        // Rollback details go to the log (eprintln); the user sees the cause and what to do.
        assert!(error.contains("SYNTH registry denied"));
        assert!(error.contains("Redémarrez PromptShot"));
        assert!(!error.contains("Err("));
    }
    #[test]
    fn failed_reservation_never_touches_startup_or_file() {
        let old = Settings::default();
        let mut next = old.clone();
        next.area_shortcut = "Alt+F9".into();
        assert!(commit_with_effects(
            &old,
            &next,
            |_| Err("SYNTH conflict".into()),
            |_| panic!("registry touched"),
            |_| panic!("file touched")
        )
        .is_err());
    }
    #[test]
    fn corrupt_and_future_preferences_are_preserved_on_updates() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        for text in [
            "corrupt",
            r#"{"version":2,"theme":"light"}"#,
            r#"{"timerSeconds":0}"#,
        ] {
            fs::write(&path, text).unwrap();
            assert!(load(&path).is_err());
            assert!(update_favorite(&path, "#ABCDEF", true).is_err());
            assert_eq!(fs::read_to_string(&path).unwrap(), text);
        }
    }
    #[test]
    fn atomic_write_failure_preserves_previous_preferences() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        let old = Settings::default();
        save(&path, &old).unwrap();
        let bytes = fs::read(&path).unwrap();
        fs::create_dir(path.with_extension("json.tmp")).unwrap();
        let mut next = old.clone();
        next.theme = "light".into();
        assert!(save(&path, &next).is_err());
        assert_eq!(fs::read(&path).unwrap(), bytes);
    }
    #[test]
    fn startup_rollback_preserves_exact_preexisting_registry_entry() {
        use std::cell::RefCell;
        let previous = Some(StartupValue {
            kind: 2,
            bytes: vec![12, 34, 0, 0],
        });
        let command = StartupValue {
            kind: 1,
            bytes: vec![56, 78, 0, 0],
        };
        let plan = StartupChange {
            previous: previous.clone(),
            command: command.clone(),
            enabled: true,
        };
        let old = Settings::default();
        let mut next = old.clone();
        next.launch_at_startup = true;
        let writes = RefCell::new(Vec::new());
        assert!(commit_with_effects(
            &old,
            &next,
            |_| Ok(()),
            |value| {
                writes.borrow_mut().push(plan.target(value).cloned());
                Ok(())
            },
            |_| Err("SYNTH disk denied".into())
        )
        .is_err());
        assert_eq!(*writes.borrow(), vec![Some(command), previous]);
    }
    #[test]
    fn defaults_and_migration() {
        assert_eq!(decode("{}"), Ok(Settings::default()));
        assert_eq!(
            decode(r#"{"version":0,"theme":"light"}"#).unwrap().theme,
            "light"
        );
        assert!(decode(r#"{"version":2}"#).is_err());
        assert!(decode(r#"{"timerSeconds":0}"#).is_err());
        assert!(decode(r#"{"areaShortcut":"Win+Shift+S"}"#).is_err());
        assert!(decode("corrupt").is_err());
        assert!(decode(r#"{"version":-1}"#).is_err());
        assert!(decode(r#"{"version":0.5}"#).is_err());
    }
    #[test]
    fn local_roundtrip_and_replace() {
        let dir =
            std::env::temp_dir().join(format!("promptshot-settings-test-{}", std::process::id()));
        let path = dir.join("settings.json");
        let mut s = Settings::default();
        save(&path, &s).unwrap();
        assert_eq!(load(&path).unwrap(), s);
        s.theme = "light".into();
        save(&path, &s).unwrap();
        assert_eq!(load(&path).unwrap(), s);
        fs::remove_dir_all(dir).unwrap();
    }
}
