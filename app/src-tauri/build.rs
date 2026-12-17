// Axe 2 de l'audit : les commandes de l'application sont déclarées à tauri-build. Tauri génère alors
// une permission « allow-<commande> » par commande et refuse, à l'exécution, toute commande qu'aucune
// capability (capabilities/*.json) n'accorde à la fenêtre appelante.
// Liste à tenir identique à generate_handler! (lib.rs) : src/ipcCapabilities.contract.test.ts le vérifie.
const COMMANDS: &[&str] = &[
    // history_adapter
    "history_list_page", "history_read", "history_restore", "history_delete", "history_stats",
    "history_status", "history_annotate", "history_copy", "history_drag", "history_pin",
    // ocr_adapter
    "editor_ocr", "editor_ocr_capabilities",
    // export
    "editor_export",
    // project
    "project_open", "project_save", "project_accept", "project_reject", "project_original",
    "project_confirm_close",
    // palette
    "pick_screen_color", "cancel_screen_color",
    // settings
    "get_settings", "set_settings", "set_favorite_color", "open_settings", "choose_save_directory",
    "check_shortcut", "shortcut_conflicts", "open_folder", "suspend_shortcuts", "open_history",
    // welcome
    "welcome_ready", "welcome_try", "open_welcome",
    // capture
    "overlay_monitor", "overlay_painted", "finish_area", "selection_relay", "all_in_one_choose",
    "all_in_one_ocr", "all_in_one_copy_text", "all_in_one_ocr_capabilities", "scroll_start",
    "scroll_begin", "scroll_step", "scroll_stop", "scroll_cancel", "finish_window",
    "reserve_window_transparent", "finish_window_transparent", "cancel_window_transparent",
    "timer_fire", "magnifier", "cancel_capture",
    // quick
    "quick_list", "quick_copy", "quick_save", "quick_close", "quick_restore", "quick_drag",
    "quick_annotate", "quick_layout", "quick_info",
    // pinned
    "quick_pin", "pinned_read", "pinned_close", "pinned_resize", "pinned_move", "pinned_action",
    // editor
    "editor_ready", "editor_pending", "editor_report",
];

fn main() {
    tauri_build::try_build(
        tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(COMMANDS)),
    )
    .expect("échec de tauri-build");
}
