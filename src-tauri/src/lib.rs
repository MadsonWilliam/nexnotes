mod commands;
mod db;
mod hotkey;
mod window;

use serde::Serialize;
use tauri::{
    AppHandle, Manager, State, WindowEvent,
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
};

/// Default global shortcut (D-001). Becomes configurable in M3.
const DEFAULT_HOTKEY: &str = "Alt+/";
/// Dev/test override, e.g. to measure while another app (Raycast) holds Alt+/.
const HOTKEY_ENV: &str = "NEXNOTES_HOTKEY";

/// What the screen needs to know about the global shortcut.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct HotkeyStatus {
    shortcut: String,
    /// Human message in pt-BR when the shortcut could not be registered.
    error: Option<String>,
}

fn chosen_hotkey(env_value: Option<String>) -> String {
    env_value
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty())
        .unwrap_or_else(|| DEFAULT_HOTKEY.to_string())
}

fn hotkey_error_message(shortcut: &str, err: &hotkey::HotkeyError) -> String {
    match err {
        hotkey::HotkeyError::AlreadyInUse => format!(
            "O atalho {shortcut} já está sendo usado por outro programa (por exemplo, o Raycast). \
             Feche o outro programa ou troque o atalho dele e abra o NexNotes de novo."
        ),
        other => format!("Não foi possível usar o atalho {shortcut}: {other}."),
    }
}

fn wants_quit(args: &[String]) -> bool {
    // Whether the plugin includes argv[0] or not, no program is called "--quit".
    args.iter().any(|a| a == "--quit")
}

#[tauri::command]
fn hide_window(app: AppHandle) {
    window::hide(&app);
}

#[tauri::command]
fn hotkey_status(status: State<'_, HotkeyStatus>) -> HotkeyStatus {
    status.inner().clone()
}

fn setup_tray(app: &tauri::App, shortcut: &str) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "open", "Abrir NexNotes", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Sair", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &quit])?;

    TrayIconBuilder::with_id("main")
        .icon(app.default_window_icon().cloned().expect("bundle icon"))
        .tooltip(format!("NexNotes ({shortcut})"))
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "open" => window::show(app),
            // Never exit before the screen confirms its last save (E02).
            "quit" => commands::request_quit(app),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                window::show(tray.app_handle());
            }
        })
        .build(app)?;
    Ok(())
}

fn setup_hotkey(app: &tauri::App, shortcut: &str) -> HotkeyStatus {
    let handle = app.handle().clone();
    let result = hotkey::parse(shortcut).and_then(|spec| {
        hotkey::spawn_listener(spec, move || {
            let h = handle.clone();
            // Window calls must run on the main (UI) thread.
            let _ = handle.run_on_main_thread(move || window::toggle(&h));
        })
    });
    HotkeyStatus {
        shortcut: shortcut.to_string(),
        error: result.err().map(|e| hotkey_error_message(shortcut, &e)),
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // Must be the first plugin (Tauri docs). A second launch just shows the window.
        // `nexnotes.exe --quit` asks the running app to save and exit (same path as the tray).
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            if wants_quit(&args) {
                commands::request_quit(app);
            } else {
                window::show(app);
            }
        }))
        // Ctrl+click on a link opens the browser (scope in capabilities: http, https, mailto;
        // http is allowed for intranet links, D-046).
        .plugin(tauri_plugin_opener::init())
        .manage(commands::QuitGate::default())
        .invoke_handler(tauri::generate_handler![
            hide_window,
            hotkey_status,
            commands::notes_bootstrap,
            commands::note_open,
            commands::note_create,
            commands::note_save,
            commands::note_list,
            commands::note_trash,
            commands::note_restore,
            commands::flush_done,
            commands::note_snapshot,
            commands::notes_search,
            commands::notes_titles,
            commands::notes_tags,
            commands::note_pin,
            commands::note_duplicate,
            commands::trash_list,
            commands::note_delete_forever,
            commands::note_versions,
            commands::note_version_restore,
            commands::setting_get,
            commands::setting_set,
            commands::window_set_effect,
        ])
        .setup(|app| {
            // Reaching setup means we are the first instance: with `--quit` and no
            // app running there is nothing to close, so leave without opening anything.
            if wants_quit(&std::env::args().collect::<Vec<_>>()) {
                std::process::exit(0);
            }
            // Storage first: the screen asks for the last note as soon as it loads.
            let storage = commands::open_storage(app.handle());
            app.manage(storage);
            let shortcut = chosen_hotkey(std::env::var(HOTKEY_ENV).ok());
            setup_tray(app, &shortcut)?;
            let status = setup_hotkey(app, &shortcut);
            let failed = status.error.is_some();
            app.manage(status);
            if failed {
                // Without a hotkey the app would be invisible: open it so the user sees why.
                window::show(app.handle());
            } else if let Some(w) = app.get_webview_window(window::MAIN) {
                // Starts hidden: low memory until the first Alt + /.
                window::set_memory_low(&w, true);
            }
            Ok(())
        })
        .on_window_event(|win, event| {
            // Closing the window only hides it; "Sair" in the tray quits.
            if let WindowEvent::CloseRequested { api, .. } = event
                && win.label() == window::MAIN
            {
                api.prevent_close();
                window::hide(win.app_handle());
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running NexNotes");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_hotkey_parses() {
        assert!(hotkey::parse(DEFAULT_HOTKEY).is_ok());
    }

    #[test]
    fn env_override_is_optional() {
        assert_eq!(chosen_hotkey(None), DEFAULT_HOTKEY);
        assert_eq!(chosen_hotkey(Some("  ".into())), DEFAULT_HOTKEY);
        assert_eq!(chosen_hotkey(Some(" Ctrl+Alt+/ ".into())), "Ctrl+Alt+/");
    }

    #[test]
    fn quit_flag_is_an_exact_argument() {
        let a = |v: &[&str]| v.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        assert!(wants_quit(&a(&["nexnotes.exe", "--quit"])));
        assert!(!wants_quit(&a(&["nexnotes.exe"])));
        assert!(wants_quit(&a(&["--quit"])), "with or without argv[0]");
        assert!(!wants_quit(&a(&["nexnotes.exe", "--quitx"])));
    }

    #[test]
    fn in_use_message_is_human() {
        let msg = hotkey_error_message("Alt+/", &hotkey::HotkeyError::AlreadyInUse);
        assert!(msg.contains("Alt+/") && msg.contains("outro programa"));
    }
}
