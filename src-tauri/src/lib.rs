mod autostart;
mod commands;
mod data;
mod db;
mod hotkey;
mod prefs;
mod shell;
mod updater;
mod window;

use tauri::{
    AppHandle, Manager, RunEvent, WindowEvent,
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
};

use crate::hotkey::Slot;
use crate::shell::{HotkeyStatus, shell};

fn wants_quit(args: &[String]) -> bool {
    // Whether the plugin includes argv[0] or not, no program is called "--quit".
    args.iter().any(|a| a == "--quit")
}

#[tauri::command]
fn hide_window(app: AppHandle) {
    window::hide(&app);
}

/// The global shortcut's status (the screen shows its error, if any).
#[tauri::command]
fn hotkey_status(app: AppHandle) -> Option<HotkeyStatus> {
    shell(&app).lock().global.clone()
}

const TRAY: &str = "main";

pub(crate) fn update_tray_tooltip(app: &AppHandle) {
    let shortcut = shell(app).global_shortcut();
    if let Some(tray) = app.tray_by_id(TRAY) {
        let _ = tray.set_tooltip(Some(format!("NexNotes ({shortcut})")));
    }
}

fn setup_tray(app: &tauri::App) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "open", "Abrir NexNotes", true, None::<&str>)?;
    let new_note = MenuItem::with_id(app, "new", "Nova nota", true, None::<&str>)?;
    let settings = MenuItem::with_id(app, "settings", "Configurações", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Sair", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &new_note, &settings, &quit])?;

    TrayIconBuilder::with_id(TRAY)
        .icon(app.default_window_icon().cloned().expect("bundle icon"))
        .tooltip("NexNotes")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "open" => window::show(app),
            "new" => open_with(app, "capture"),
            "settings" => open_with(app, "settings"),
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

/// Shows the window and asks the screen for an action (new note, settings).
fn open_with(app: &AppHandle, action: &'static str) {
    shell(app).request_action(app, action);
    window::show(app);
}

fn on_hotkey(app: &AppHandle, slot: Slot) {
    let h = app.clone();
    // Window calls must run on the main (UI) thread.
    let _ = app.run_on_main_thread(move || match slot {
        Slot::Main => window::toggle(&h),
        Slot::Capture => open_with(&h, "capture"),
    });
}

/// Registers the saved shortcuts. A failure is shown on screen, never fatal.
fn setup_hotkeys(app: &tauri::App) {
    let sh = shell(app.handle());
    let handle = app.handle().clone();
    match hotkey::Service::start(move |slot| on_hotkey(&handle, slot)) {
        Ok(service) => sh.set_service(service),
        Err(e) => eprintln!("NexNotes: atalhos indisponíveis: {e}"),
    }
    let global = sh.global_shortcut();
    let status = HotkeyStatus {
        error: sh.register(Slot::Main, Some(&global)).err(),
        shortcut: global,
    };
    let capture = sh.lock().hotkeys.capture.clone();
    let capture = capture.map(|c| HotkeyStatus {
        error: sh.register(Slot::Capture, Some(&c)).err(),
        shortcut: c,
    });
    let mut s = sh.lock();
    s.global = Some(status);
    s.capture = capture;
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        // Must be the first plugin (Tauri docs). A second launch just shows the window.
        // `nexnotes.exe --quit` asks the running app to save and exit (same path as the tray).
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            if wants_quit(&args) {
                commands::request_quit(app);
            } else if !args.iter().any(|a| a == autostart::ARG) {
                window::show(app);
            }
        }))
        // Ctrl+click on a link opens the browser (scope in capabilities: http, https, mailto;
        // http is allowed for intranet links, D-046).
        .plugin(tauri_plugin_opener::init())
        // Folder and file pickers for backup, export and import (M4), opened from Rust only.
        .plugin(tauri_plugin_dialog::init())
        // Updates from our GitHub releases, signed with our own key (M5, D-071).
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(updater::Updates::default())
        .manage(commands::QuitGate::default())
        .manage(data::Backups::default())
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
            commands::prefs_get,
            commands::onboarding_done,
            commands::prefs_set_hotkeys,
            commands::prefs_set_window,
            commands::prefs_set_system,
            commands::unload_ready,
            commands::pending_action_take,
            commands::open_data_dir,
            data::backup_status,
            data::backup_now,
            data::backup_inspect,
            data::backup_choose_extra,
            data::backup_clear_extra,
            data::backup_restore,
            data::export_all,
            data::import_notes,
            updater::update_check,
            updater::update_pending,
            updater::update_install,
        ])
        .setup(|app| {
            // Reaching setup means we are the first instance: with `--quit` and no
            // app running there is nothing to close, so leave without opening anything.
            if wants_quit(&std::env::args().collect::<Vec<_>>()) {
                std::process::exit(0);
            }
            // Storage first: the screen asks for the last note as soon as it loads.
            let storage = commands::open_storage(app.handle());
            let db = storage.get().ok();
            let test_data = std::env::var_os(commands::DATA_DIR_ENV).is_some_and(|v| !v.is_empty());
            let dir = commands::data_dir(app.handle()).ok();
            app.manage(shell::Shell::new(db.as_deref(), dir, test_data));
            app.manage(storage);
            setup_tray(app)?;
            setup_hotkeys(app);
            update_tray_tooltip(app.handle());
            shell::spawn_economy_thread(app.handle().clone());
            let sh = app.handle().clone();
            std::thread::spawn(move || shell(&sh).sync_autostart());
            // Daily backup (M4): at start, and again on each hide once a day has passed.
            data::maybe_daily(app.handle());
            // Update check (D-070): at most once a day, only if on.
            updater::maybe_check(app.handle());
            let failed = shell(app.handle())
                .lock()
                .global
                .as_ref()
                .is_some_and(|g| g.error.is_some());
            if let Some(w) = app.get_webview_window(window::MAIN) {
                window::apply_window_prefs(app.handle(), &w);
            }
            let first_run = shell(app.handle()).lock().first_run;
            if failed || first_run {
                // Without a hotkey the app would be invisible: open it so the user sees why.
                // On the first start the welcome screen explains Alt + / (M5.1).
                window::show(app.handle());
            } else if let Some(w) = app.get_webview_window(window::MAIN) {
                // Starts hidden: low memory until the first Alt + /.
                window::set_memory_low(&w, true);
                shell(app.handle()).arm_economy(true);
            }
            Ok(())
        })
        .on_window_event(|win, event| {
            if win.label() != window::MAIN {
                return;
            }
            match event {
                // Closing the window only hides it; "Sair" in the tray quits.
                WindowEvent::CloseRequested { api, .. } => {
                    api.prevent_close();
                    window::hide(win.app_handle());
                }
                // "Esconder ao perder o foco" (the screen saves on blur by itself).
                WindowEvent::Focused(false) => {
                    let app = win.app_handle();
                    if shell(app).lock().window.hide_on_blur && win.is_visible().unwrap_or(false) {
                        window::hide(app);
                    }
                }
                WindowEvent::Destroyed => window::on_destroyed(win.app_handle()),
                _ => {}
            }
        })
        .build(tauri::generate_context!())
        .expect("error while running NexNotes");
    app.run(|_app, event| {
        // Economy mode closes the only window: that must not end the app.
        // "Sair" goes through `AppHandle::exit`, which carries an exit code.
        if let RunEvent::ExitRequested {
            code: None, api, ..
        } = event
        {
            api.prevent_exit();
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_hotkey_parses() {
        assert!(hotkey::parse(prefs::DEFAULT_HOTKEY).is_ok());
    }

    #[test]
    fn quit_flag_is_an_exact_argument() {
        let a = |v: &[&str]| v.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        assert!(wants_quit(&a(&["nexnotes.exe", "--quit"])));
        assert!(!wants_quit(&a(&["nexnotes.exe"])));
        assert!(wants_quit(&a(&["--quit"])), "with or without argv[0]");
        assert!(!wants_quit(&a(&["nexnotes.exe", "--quitx"])));
    }
}
