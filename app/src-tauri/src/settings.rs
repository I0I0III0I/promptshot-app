//! Versioned local preferences. No screen access; startup integration is explicit (see DECISIONS_REGLAGES).
use serde::{Deserialize, Serialize};
use std::{fs, path::Path, sync::Mutex};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

static WRITE_LOCK: Mutex<()> = Mutex::new(());
static ACTIVE_SHORTCUT: Mutex<Option<Shortcut>> = Mutex::new(None);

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
    let _ = app.emit("settings-changed", &settings);
    Ok(settings.favorite_colors)
}
fn path(app: &AppHandle) -> Result<std::path::PathBuf, String> {
    // Bancs de test : réglages isolés, jamais ceux de l'utilisateur.
    if let Ok(dir) = std::env::var("PROMPTSHOT_CONFIG_DIR") {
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
    activate_shortcut(app, &s.area_shortcut)
}
fn activate_shortcut(app: &AppHandle, value: &str) -> Result<(), String> {
    let shortcut: Shortcut = value
        .parse()
        .map_err(|e| format!("Raccourci invalide : {e}"))?;
    let mut active = ACTIVE_SHORTCUT.lock().map_err(|e| e.to_string())?;
    let old = active.unwrap_or_else(crate::default_shortcut);
    if *active == Some(shortcut) {
        return Ok(());
    }
    // The default is owned by lib.rs until the integrator uses initialize().
    if shortcut == old && app.global_shortcut().is_registered(shortcut) {
        *active = Some(shortcut);
        return Ok(());
    }
    app.global_shortcut()
        .on_shortcut(shortcut, |app, sc, event| {
            // lib.rs's global handler already dispatches the default: avoid a double capture.
            if *sc != crate::default_shortcut() && event.state() == ShortcutState::Pressed {
                crate::capture::trigger(app, crate::capture::Mode::Area, 0);
            }
        })
        .map_err(|e| {
            format!(
                "Conflit de raccourci (Windows / Raycast / PowerToys / autre application) : {e}"
            )
        })?;
    if old != shortcut && app.global_shortcut().is_registered(old) {
        if let Err(e) = app.global_shortcut().unregister(old) {
            let _ = app.global_shortcut().unregister(shortcut);
            return Err(format!("Ancien raccourci conservé : {e}"));
        }
    }
    *active = Some(shortcut);
    Ok(())
}
fn startup(enabled: bool) -> Result<(), String> {
    use windows_sys::Win32::Foundation::{ERROR_FILE_NOT_FOUND, ERROR_SUCCESS};
    use windows_sys::Win32::System::Registry::*;
    let wide = |s: &str| s.encode_utf16().chain(Some(0)).collect::<Vec<u16>>();
    let subkey = wide(r"Software\Microsoft\Windows\CurrentVersion\Run");
    let name = wide("PromptShot");
    unsafe {
        let mut key = std::ptr::null_mut();
        let status = RegCreateKeyExW(
            HKEY_CURRENT_USER,
            subkey.as_ptr(),
            0,
            std::ptr::null(),
            0,
            KEY_SET_VALUE,
            std::ptr::null(),
            &mut key,
            std::ptr::null_mut(),
        );
        if status != ERROR_SUCCESS {
            return Err(format!("Registre Windows : {status}"));
        }
        let status = if enabled {
            let exe = std::env::current_exe().map_err(|e| {
                RegCloseKey(key);
                e.to_string()
            })?;
            let command = wide(&format!("\"{}\"", exe.display()));
            RegSetValueExW(
                key,
                name.as_ptr(),
                0,
                REG_SZ,
                command.as_ptr() as *const u8,
                (command.len() * 2) as u32,
            )
        } else {
            RegDeleteValueW(key, name.as_ptr())
        };
        RegCloseKey(key);
        if status == ERROR_SUCCESS || (!enabled && status == ERROR_FILE_NOT_FOUND) {
            Ok(())
        } else {
            Err(format!("Registre Windows : {status}"))
        }
    }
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
    activate_shortcut(&app, &settings.area_shortcut)?;
    if let Err(e) = startup(settings.launch_at_startup).and_then(|_| save(&path(&app)?, &settings))
    {
        let rollback_shortcut = activate_shortcut(&app, &old.area_shortcut);
        let rollback_startup = startup(old.launch_at_startup);
        return Err(format!("{e} ; restauration raccourci : {rollback_shortcut:?}, démarrage : {rollback_startup:?}"));
    }
    let _ = app.emit("settings-changed", &settings);
    Ok(settings)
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
