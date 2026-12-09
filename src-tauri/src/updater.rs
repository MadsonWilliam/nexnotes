//! Updates (M5): the app asks GitHub for `latest.json` of the newest release, and
//! installs only when the owner clicks. The package must carry a signature made
//! with our own key (D-071); `tauri-plugin-updater` refuses anything else.
//!
//! - Automatic check (D-070): at start and on show, at most once a day, never on a
//!   timer; off in Settings > Sistema. Never in debug builds nor with a test data
//!   folder (tests and measurements must not touch the network).
//! - The check sends no note data: it is one HTTPS GET of a public file.

use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, Runtime};
use tauri_plugin_updater::{Update, UpdaterExt};

use crate::commands::{CmdError, Storage};
use crate::db::{now_ms, settings};

pub const UPDATE_EVENT: &str = "nexnotes://update";
const LAST_CHECK: &str = "update.lastCheck";
const DAY_MS: i64 = 86_400_000;

#[derive(Default)]
pub struct Updates {
    checking: AtomicBool,
    /// The update found by the last check, kept until the owner installs it.
    found: Mutex<Option<Update>>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Available {
    pub version: String,
    pub current: String,
    /// Release notes from the release (shown as plain text).
    pub notes: Option<String>,
}

fn available(u: &Update) -> Available {
    Available {
        version: u.version.clone(),
        current: u.current_version.clone(),
        notes: u.body.clone().map(|b| b.chars().take(4000).collect()),
    }
}

fn err(message: impl Into<String>) -> CmdError {
    CmdError::new("update", message)
}

/// Tests (temporary data folder) and debug builds never check.
fn enabled_here() -> bool {
    !cfg!(debug_assertions)
        && std::env::var_os(crate::commands::DATA_DIR_ENV).is_none_or(|v| v.is_empty())
}

/// Is a daily check due? `last` is when the last one happened.
pub fn due(last: Option<i64>, now: i64) -> bool {
    match last {
        None => true,
        // A last check "in the future" (clock moved back) does not block for long.
        Some(t) => now - t >= DAY_MS || t > now + 3_600_000,
    }
}

async fn check_now<R: Runtime>(app: &AppHandle<R>) -> Result<Option<Available>, CmdError> {
    let updates = app.state::<Updates>();
    if updates.checking.swap(true, Ordering::SeqCst) {
        return Ok(None);
    }
    let result = async {
        let updater = app
            .updater()
            .map_err(|e| err(format!("não foi possível procurar atualização ({e})")))?;
        let found = updater
            .check()
            .await
            .map_err(|e| err(format!("não foi possível procurar atualização ({e})")))?;
        if let Ok(db) = app.state::<Storage>().get() {
            let _ = settings::set(&db, LAST_CHECK, &now_ms().to_string());
        }
        let info = found.as_ref().map(available);
        *updates.found.lock().unwrap_or_else(|e| e.into_inner()) = found;
        Ok(info)
    }
    .await;
    updates.checking.store(false, Ordering::SeqCst);
    result
}

/// The automatic check, if on and due (called at start and on show).
pub fn maybe_check<R: Runtime>(app: &AppHandle<R>) {
    if !enabled_here() || !crate::shell::shell(app).lock().system.update_check {
        return;
    }
    let last = app
        .state::<Storage>()
        .get()
        .ok()
        .and_then(|db| settings::get(&db, LAST_CHECK).ok().flatten())
        .and_then(|v| v.parse::<i64>().ok());
    if !due(last, now_ms()) {
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        if let Ok(Some(info)) = check_now(&app).await {
            let _ = app.emit_to(crate::window::MAIN, UPDATE_EVENT, info);
        }
    });
}

/// "Procurar atualização" in Settings.
#[tauri::command]
pub async fn update_check(app: AppHandle) -> Result<Option<Available>, CmdError> {
    if cfg!(debug_assertions) {
        return Err(err(
            "em modo de desenvolvimento o app não procura atualização",
        ));
    }
    check_now(&app).await
}

/// The update found earlier, if any (the screen asks after it loads).
#[tauri::command]
pub fn update_pending(app: AppHandle) -> Option<Available> {
    app.state::<Updates>()
        .found
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .as_ref()
        .map(available)
}

/// Downloads, checks the signature and runs the installer. The screen has saved
/// the open note first (same path as "Sair"). On Windows the installer closes
/// the app by itself and opens the new version.
#[tauri::command]
pub async fn update_install(app: AppHandle) -> Result<(), CmdError> {
    let update = app
        .state::<Updates>()
        .found
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .clone()
        .ok_or_else(|| err("nenhuma atualização pendente; procure de novo"))?;
    update
        .download_and_install(|_, _| {}, || {})
        .await
        .map_err(|e| {
            err(format!(
                "a atualização não foi instalada ({e}); a versão atual continua"
            ))
        })?;
    app.restart();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn at_most_once_a_day() {
        let t = 1_796_825_550_000;
        assert!(due(None, t));
        assert!(!due(Some(t - 1000), t));
        assert!(due(Some(t - DAY_MS), t));
        assert!(due(Some(t + 2 * 3_600_000), t), "clock moved back");
    }
}
