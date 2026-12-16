//! Dialogues natifs homogènes (S10) : titre « PromptShot », consigne principale, texte, boutons nommés.
//! TaskDialogIndirect est chargé dynamiquement : il n'existe que dans comctl32 v6 (manifeste de
//! l'application). Sans lui (binaire de test), repli sur rfd : jamais d'échec de chargement.
use windows_sys::Win32::{
    Foundation::{BOOL, HWND},
    System::LibraryLoader::{GetProcAddress, LoadLibraryW},
    UI::Controls::{
        TASKDIALOGCONFIG, TASKDIALOG_BUTTON, TDF_ALLOW_DIALOG_CANCELLATION, TDF_POSITION_RELATIVE_TO_WINDOW,
        TD_ERROR_ICON, TD_WARNING_ICON,
    },
};

const TITLE: &str = "PromptShot";
const FIRST_ID: i32 = 1000;
const IDCANCEL: i32 = 2;

type TaskDialogIndirect =
    unsafe extern "system" fn(*const TASKDIALOGCONFIG, *mut i32, *mut i32, *mut BOOL) -> i32;

fn wide(value: &str) -> Vec<u16> {
    value.encode_utf16().chain(Some(0)).collect()
}

fn task_dialog() -> Option<TaskDialogIndirect> {
    unsafe {
        let module = LoadLibraryW(wide("comctl32.dll").as_ptr());
        if module.is_null() {
            return None;
        }
        GetProcAddress(module, c"TaskDialogIndirect".as_ptr().cast())
            .map(|f| std::mem::transmute::<_, TaskDialogIndirect>(f))
    }
}

#[derive(Clone, Copy)]
pub enum Level {
    Error,
    Warning,
}

/// Affiche une consigne et des boutons nommés. Renvoie l'index du bouton choisi ;
/// Échap ou la croix renvoient `cancel`.
pub fn choose(parent: Option<HWND>, level: Level, instruction: &str, content: &str, buttons: &[&str], cancel: usize) -> usize {
    let Some(show) = task_dialog() else {
        return fallback(level, instruction, content, buttons, cancel);
    };
    let title = wide(TITLE);
    let instruction_w = wide(instruction);
    let content_w = wide(content);
    let labels: Vec<Vec<u16>> = buttons.iter().map(|b| wide(b)).collect();
    let specs: Vec<TASKDIALOG_BUTTON> = labels
        .iter()
        .enumerate()
        .map(|(i, label)| TASKDIALOG_BUTTON { nButtonID: FIRST_ID + i as i32, pszButtonText: label.as_ptr() })
        .collect();
    let mut config: TASKDIALOGCONFIG = unsafe { std::mem::zeroed() };
    config.cbSize = std::mem::size_of::<TASKDIALOGCONFIG>() as u32;
    config.hwndParent = parent.unwrap_or(std::ptr::null_mut());
    config.dwFlags = TDF_ALLOW_DIALOG_CANCELLATION | if parent.is_some() { TDF_POSITION_RELATIVE_TO_WINDOW } else { 0 };
    config.pszWindowTitle = title.as_ptr();
    config.Anonymous1.pszMainIcon = match level {
        Level::Error => TD_ERROR_ICON,
        Level::Warning => TD_WARNING_ICON,
    };
    config.pszMainInstruction = instruction_w.as_ptr();
    config.pszContent = if content.is_empty() { std::ptr::null() } else { content_w.as_ptr() };
    config.cButtons = specs.len() as u32;
    config.pButtons = specs.as_ptr();
    config.nDefaultButton = FIRST_ID;
    let mut pressed = 0;
    let status = unsafe { show(&config, &mut pressed, std::ptr::null_mut(), std::ptr::null_mut()) };
    if status < 0 {
        return fallback(level, instruction, content, buttons, cancel);
    }
    button_index(pressed, buttons.len(), cancel)
}

fn button_index(pressed: i32, count: usize, cancel: usize) -> usize {
    match pressed {
        IDCANCEL => cancel,
        id if id >= FIRST_ID && ((id - FIRST_ID) as usize) < count => (id - FIRST_ID) as usize,
        _ => cancel,
    }
}

fn fallback(level: Level, instruction: &str, content: &str, buttons: &[&str], cancel: usize) -> usize {
    let description = if content.is_empty() { instruction.to_owned() } else { format!("{instruction}\n\n{content}") };
    let dialog = rfd::MessageDialog::new()
        .set_title(TITLE)
        .set_description(description)
        .set_level(match level {
            Level::Error => rfd::MessageLevel::Error,
            Level::Warning => rfd::MessageLevel::Warning,
        });
    match buttons.len() {
        0 | 1 => {
            dialog.show();
            0
        }
        2 => match dialog.set_buttons(rfd::MessageButtons::OkCancel).show() {
            rfd::MessageDialogResult::Ok => 0,
            _ => 1,
        },
        _ => match dialog.set_buttons(rfd::MessageButtons::YesNoCancel).show() {
            rfd::MessageDialogResult::Yes => 0,
            rfd::MessageDialogResult::No => 1,
            _ => cancel,
        },
    }
}

/// Erreur avec un seul bouton « OK ».
pub fn error(instruction: &str, content: &str) {
    choose(None, Level::Error, instruction, content, &["OK"], 0);
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn button_ids_map_back_to_labels_and_cancel() {
        assert_eq!(button_index(FIRST_ID, 3, 2), 0);
        assert_eq!(button_index(FIRST_ID + 1, 3, 2), 1);
        assert_eq!(button_index(IDCANCEL, 3, 2), 2);
        assert_eq!(button_index(FIRST_ID + 7, 3, 2), 2);
        assert_eq!(button_index(0, 3, 2), 2);
    }
    #[test]
    fn task_dialog_config_has_the_packed_windows_layout() {
        // commctrl.h packs TASKDIALOGCONFIG on 1 byte: 160 bytes on 64-bit Windows.
        #[cfg(target_pointer_width = "64")]
        assert_eq!(std::mem::size_of::<TASKDIALOGCONFIG>(), 160);
    }
}
