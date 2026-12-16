//! Versioned local preferences. No screen access; startup integration is explicit (see DECISIONS_REGLAGES).
use serde::{Deserialize, Serialize};
use std::{fs, path::Path, sync::Mutex};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

static WRITE_LOCK: Mutex<()> = Mutex::new(());
static ACTIVE_SHORTCUT: Mutex<Option<Shortcut>> = Mutex::new(None);

#[derive(Default)]
pub struct RuntimeSettings(Mutex<Settings>);
/// No disk IO on the hotkey path: only the last successfully read/committed preferences.
pub fn snapshot(app: &AppHandle) -> Settings {
    app.state::<RuntimeSettings>().0.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone()
}
fn publish(app: &AppHandle, settings: &Settings) {
    *app.state::<RuntimeSettings>().0.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = settings.clone();
    let _ = app.emit("settings-changed", settings);
}

pub fn report_error(error: &str) {
    eprintln!("réglages : {error}");
    rfd::MessageDialog::new()
        .set_title("PromptShot — Réglages")
        .set_description(error)
        .set_level(rfd::MessageLevel::Error)
        .show();
}

pub fn show(app: &AppHandle) -> Result<(), String> {
    let w = match app.get_webview_window("settings") {
        Some(w) => w,
        None => tauri::WebviewWindowBuilder::new(
            app,
            "settings",
            tauri::WebviewUrl::App("index.html?w=settings".into()),
        )
        .title("PromptShot — Réglages")
        .inner_size(1040.0, 780.0)
        .min_inner_size(720.0, 560.0)
        .decorations(false)
        .transparent(true)
        .shadow(true)
        .visible(false)
        .additional_browser_args(crate::WEBVIEW_ARGS)
        .build()
        .map_err(|e| e.to_string())?,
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
    let mut dialog = rfd::AsyncFileDialog::new().set_title("Dossier d’enregistrement Quick Access");
    if !directory.is_empty() {
        dialog = dialog.set_directory(directory);
    }
    Ok(dialog
        .pick_folder()
        .await
        .map(|f| f.path().to_string_lossy().into_owned()))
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
    pub area_shortcut: String,
    pub show_magnifier: bool,
    pub show_crosshair: bool,
    pub timer_seconds: u32,
    pub quick_access_seconds: u32,
    pub quick_access_position: String,
    pub quick_access_size: String,
}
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
            show_magnifier: true,
            show_crosshair: true,
            timer_seconds: 3,
            quick_access_seconds: 8,
            quick_access_position: "bottom-left".into(),
            quick_access_size: "medium".into(),
        }
    }
}
impl Settings {
    pub fn validate(&self) -> Result<(), String> {
        if self.favorite_colors.len() > 64
            || self
                .favorite_colors
                .iter()
                .enumerate()
                .any(|(i, c)| !valid_color(c) || self.favorite_colors[..i].contains(c))
        {
            return Err("Favoris invalides".into());
        }
        if self.version != 1
            || !["dark", "light", "system"].contains(&self.theme.as_str())
            || !["png", "jpg"].contains(&self.image_format.as_str())
            || !["bottom-left", "bottom-right"].contains(&self.quick_access_position.as_str())
            || !["small", "medium", "large"].contains(&self.quick_access_size.as_str())
            || !(1..=60).contains(&self.timer_seconds)
            || self.quick_access_seconds > 300
        {
            return Err("Réglages invalides (version, choix ou durée)".into());
        }
        let parts: Vec<_> = self.area_shortcut.split('+').collect();
        let key = parts.last().copied().unwrap_or("");
        let valid_key = (key.len() == 1
            && key
                .bytes()
                .all(|c| c.is_ascii_uppercase() || c.is_ascii_digit()))
            || key
                .strip_prefix('F')
                .and_then(|v| v.parse::<u8>().ok())
                .is_some_and(|n| (1..=24).contains(&n) && key == format!("F{n}"));
        if parts.len() < 2
            || !valid_key
            || parts[..parts.len() - 1]
                .iter()
                .any(|p| !["Ctrl", "Alt", "Shift"].contains(p))
            || parts
                .iter()
                .enumerate()
                .any(|(i, p)| parts[..i].contains(p))
        {
            return Err("Raccourci invalide ; Win est réservé à Windows".into());
        }
        if self.save_directory.contains('\0')
            || (!self.save_directory.is_empty() && !Path::new(&self.save_directory).is_absolute())
        {
            return Err("Le dossier doit être un chemin absolu".into());
        }
        Ok(())
    }
}
pub(crate) fn valid_color(c: &str) -> bool {
    c.len() == 7
        && c.starts_with('#')
        && c.as_bytes()[1..]
            .iter()
            .all(|b| b.is_ascii_digit() || (b'A'..=b'F').contains(b))
}
fn decode(text: &str) -> Result<Settings, String> {
    let mut value: serde_json::Value = serde_json::from_str(text).map_err(|e| e.to_string())?;
    let object = value.as_object_mut().ok_or("Réglages JSON invalides")?;
    let version = match object.get("version") {
        None => 0,
        Some(v) => v.as_u64().ok_or("Version invalide")?,
    };
    if version > 1 {
        return Err("Version future : fichier conservé sans modification".into());
    }
    object.insert("version".into(), 1.into());
    let defaults = serde_json::to_value(Settings::default()).unwrap();
    for (key, val) in defaults.as_object().unwrap() {
        object.entry(key.clone()).or_insert_with(|| val.clone());
    }
    let s: Settings = serde_json::from_value(value).map_err(|e| e.to_string())?;
    s.validate()?;
    Ok(s)
}
fn load(path: &Path) -> Result<Settings, String> {
    match fs::read_to_string(path) {
        Ok(text) => decode(&text),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Settings::default()),
        Err(e) => Err(e.to_string()),
    }
}
fn save(path: &Path, settings: &Settings) -> Result<(), String> {
    settings.validate()?;
    fs::create_dir_all(path.parent().ok_or("Dossier de configuration absent")?)
        .map_err(|e| e.to_string())?;
    let tmp = path.with_extension("json.tmp");
    let bytes = serde_json::to_vec_pretty(settings).map_err(|e| e.to_string())?;
    use std::io::Write;
    let mut file = fs::File::create(&tmp).map_err(|e| e.to_string())?;
    file.write_all(&bytes)
        .and_then(|_| file.sync_all())
        .map_err(|e| e.to_string())?;
    drop(file);
    fs::rename(&tmp, path).map_err(|e| e.to_string())
}
// Caller owns WRITE_LOCK: patch current disk state rather than an editor's stale snapshot.
fn update_favorite(path: &Path, color: &str, present: bool) -> Result<Settings, String> {
    if !valid_color(color) {
        return Err("Couleur invalide".into());
    }
    let mut s = load(path)?;
    s.favorite_colors.retain(|c| c != color || present);
    if present && !s.favorite_colors.iter().any(|c| c == color) {
        s.favorite_colors.push(color.into());
    }
    save(path, &s)?;
    let saved = load(path)?;
    if saved != s {
        return Err("Relecture des favoris différente".into());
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
/// Call once from the integrator's setup, instead of registering the fixed default shortcut.
pub fn initialize(app: &AppHandle) -> Result<(), String> {
    let s = get_settings(app.clone())?;
    *app.state::<RuntimeSettings>().0.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = s.clone();
    activate_shortcut(app, &s.area_shortcut)
}
fn activate_shortcut(app: &AppHandle, value: &str) -> Result<(), String> {
    let shortcut: Shortcut = value
        .parse()
        .map_err(|e| format!("Raccourci invalide : {e}"))?;
    let mut active = ACTIVE_SHORTCUT.lock().map_err(|e| e.to_string())?;
    replace_shortcut(
        &mut active,
        shortcut,
        |shortcut| {
            app.global_shortcut().on_shortcut(shortcut, |app, _, event| {
            // Only this callback dispatches. No plugin-wide handler, including for the default.
            if event.state() == ShortcutState::Pressed {
                crate::capture::trigger_all_in_one(app, 0);
            }
        }).map_err(|e| format!("Conflit de raccourci (Windows / Raycast / PowerToys / autre application) : {e}"))
        },
        |shortcut| {
            app.global_shortcut()
                .unregister(shortcut)
                .map_err(|e| e.to_string())
        },
    )
}
fn replace_shortcut(
    active: &mut Option<Shortcut>,
    next: Shortcut,
    mut reserve: impl FnMut(Shortcut) -> Result<(), String>,
    mut release: impl FnMut(Shortcut) -> Result<(), String>,
) -> Result<(), String> {
    if *active == Some(next) {
        return Ok(());
    }
    reserve(next)?;
    if let Some(old) = *active {
        if let Err(e) = release(old) {
            let rollback = release(next);
            return Err(format!(
                "Ancien raccourci conservé : {e} ; libération nouveau : {rollback:?}"
            ));
        }
    }
    *active = Some(next);
    Ok(())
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
        Some(StartupChange::prepare(settings.launch_at_startup)?)
    } else {
        None
    };
    let settings = commit_with_effects(
        &old,
        &settings,
        |s| activate_shortcut(&app, s),
        |enabled| {
            write_startup(
                startup
                    .as_ref()
                    .ok_or("Transaction démarrage absente")?
                    .target(enabled),
            )
        },
        |s| {
            let path = path(&app)?;
            save(&path, s)?;
            let saved = load(&path)?;
            if saved != *s {
                return Err("Relecture des réglages différente".into());
            }
            Ok(saved)
        },
    )?;
    publish(&app, &settings);
    Ok(settings)
}

// The production transaction, exercised without ever registering a shortcut or touching HKCU.
fn commit_with_effects(
    old: &Settings,
    next: &Settings,
    mut shortcut: impl FnMut(&str) -> Result<(), String>,
    mut startup: impl FnMut(bool) -> Result<(), String>,
    persist: impl FnOnce(&Settings) -> Result<Settings, String>,
) -> Result<Settings, String> {
    next.validate()?;
    let sc_changed = old.area_shortcut != next.area_shortcut;
    let startup_changed = old.launch_at_startup != next.launch_at_startup;
    if sc_changed {
        shortcut(&next.area_shortcut)?;
    }
    let result = (|| {
        if startup_changed {
            startup(next.launch_at_startup)?;
        }
        persist(next)
    })();
    if let Err(e) = result {
        let sc = if sc_changed {
            shortcut(&old.area_shortcut)
        } else {
            Ok(())
        };
        let boot = if startup_changed {
            startup(old.launch_at_startup)
        } else {
            Ok(())
        };
        return Err(format!(
            "{e} ; restauration raccourci : {sc:?}, démarrage : {boot:?}"
        ));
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
                calls.borrow_mut().push(format!("shortcut:{s}"));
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
    fn shortcut_reservation_keeps_old_on_conflict_and_undoes_failed_unregistration() {
        use std::cell::RefCell;
        let old: Shortcut = "Ctrl+Shift+S".parse().unwrap();
        let next: Shortcut = "Alt+F9".parse().unwrap();
        let mut active = Some(old);
        let held = RefCell::new(vec![old]);
        assert!(replace_shortcut(
            &mut active,
            next,
            |_| Err("SYNTH conflict".into()),
            |_| panic!("must not release old")
        )
        .is_err());
        assert_eq!(active, Some(old));
        assert!(replace_shortcut(
            &mut active,
            next,
            |s| {
                held.borrow_mut().push(s);
                Ok(())
            },
            |s| {
                if s == old {
                    Err("SYNTH release failed".into())
                } else {
                    held.borrow_mut().retain(|v| *v != s);
                    Ok(())
                }
            }
        )
        .is_err());
        assert_eq!(active, Some(old));
        assert_eq!(*held.borrow(), vec![old]);
        replace_shortcut(
            &mut active,
            next,
            |s| {
                held.borrow_mut().push(s);
                Ok(())
            },
            |s| {
                held.borrow_mut().retain(|v| *v != s);
                Ok(())
            },
        )
        .unwrap();
        assert_eq!(active, Some(next));
        assert_eq!(*held.borrow(), vec![next]);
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
    fn startup_reserves_saved_shortcut_once_and_can_return_to_default() {
        use std::cell::RefCell;
        let custom: Shortcut = "Alt+F9".parse().unwrap();
        let default: Shortcut = "Ctrl+Shift+S".parse().unwrap();
        let calls = RefCell::new(Vec::new());
        let mut active = None;
        for requested in [custom, custom, default, default] {
            replace_shortcut(
                &mut active,
                requested,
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
        assert_eq!(active, Some(default));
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
                if s == old.area_shortcut {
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
        for expected in [
            "SYNTH registry denied",
            "SYNTH rollback shortcut",
            "SYNTH rollback startup",
        ] {
            assert!(error.contains(expected));
        }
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
