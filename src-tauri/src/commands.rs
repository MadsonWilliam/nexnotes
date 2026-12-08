//! Commands the screen calls for notes, plus the "quit only after saving" gate.
//!
//! Note commands use `#[tauri::command(async)]` so SQLite never runs on the UI thread.

use std::path::PathBuf;
use std::sync::Mutex;
use std::sync::mpsc;
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};

use crate::db::{Db, DbError, notes};

/// Dev/test override so automated runs never touch the owner's notes.
pub const DATA_DIR_ENV: &str = "NEXNOTES_DATA_DIR";
/// How long "Sair" waits for the screen to confirm its last save.
pub const QUIT_FLUSH_TIMEOUT: Duration = Duration::from_secs(2);
pub const FLUSH_EVENT: &str = "nexnotes://flush";

/// The database, or why it could not be opened (the app still starts).
pub struct Storage(pub Result<Db, String>);

#[derive(Debug, Serialize)]
pub struct CmdError {
    code: &'static str,
    message: String,
}

impl From<DbError> for CmdError {
    fn from(e: DbError) -> Self {
        let current_rev = match e {
            DbError::Conflict { current_rev } => Some(current_rev),
            _ => None,
        };
        let mut message = e.to_string();
        if let Some(r) = current_rev {
            message.push_str(&format!(" (rev {r})"));
        }
        CmdError {
            code: e.code(),
            message,
        }
    }
}

fn db<'a>(s: &'a State<'_, Storage>) -> Result<&'a Db, CmdError> {
    s.0.as_ref().map_err(|m| CmdError {
        code: "unavailable",
        message: m.clone(),
    })
}

pub fn data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    if let Some(dir) = std::env::var_os(DATA_DIR_ENV).filter(|v| !v.is_empty()) {
        return Ok(PathBuf::from(dir));
    }
    app.path().app_data_dir().map_err(|e| e.to_string())
}

pub fn open_storage(app: &AppHandle) -> Storage {
    let opened = data_dir(app).and_then(|dir| Db::open(&dir).map_err(|e| e.to_string()));
    if let Err(e) = &opened {
        eprintln!("NexNotes: banco indisponível: {e}");
    }
    Storage(opened)
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Bootstrap {
    note: Option<notes::Note>,
    /// Set when an unreadable database was moved aside (kept, not deleted).
    quarantined: Option<String>,
    pre_migration_backup: Option<String>,
    data_file: String,
}

#[tauri::command(async)]
pub fn notes_bootstrap(storage: State<'_, Storage>) -> Result<Bootstrap, CmdError> {
    let db = db(&storage)?;
    let path_str = |p: &Option<PathBuf>| p.as_ref().map(|p| p.display().to_string());
    Ok(Bootstrap {
        note: notes::last(db)?,
        quarantined: path_str(&db.report.quarantined),
        pre_migration_backup: path_str(&db.report.pre_migration_backup),
        data_file: db.path.display().to_string(),
    })
}

#[tauri::command(async)]
pub fn note_open(storage: State<'_, Storage>, id: String) -> Result<notes::Note, CmdError> {
    Ok(notes::open(db(&storage)?, &id)?)
}

#[tauri::command(async)]
pub fn note_create(storage: State<'_, Storage>, body: String) -> Result<notes::Note, CmdError> {
    Ok(notes::create(db(&storage)?, &body)?)
}

#[tauri::command(async)]
pub fn note_save(
    storage: State<'_, Storage>,
    id: String,
    body: String,
    rev: i64,
) -> Result<notes::Saved, CmdError> {
    Ok(notes::save(db(&storage)?, &id, &body, rev)?)
}

#[tauri::command(async)]
pub fn note_list(
    storage: State<'_, Storage>,
    limit: u32,
    offset: u32,
) -> Result<Vec<notes::NoteSummary>, CmdError> {
    Ok(notes::list(db(&storage)?, limit, offset)?)
}

#[tauri::command(async)]
pub fn note_trash(storage: State<'_, Storage>, id: String) -> Result<(), CmdError> {
    Ok(notes::trash(db(&storage)?, &id)?)
}

#[tauri::command(async)]
pub fn note_restore(storage: State<'_, Storage>, id: String) -> Result<(), CmdError> {
    Ok(notes::restore(db(&storage)?, &id)?)
}

// ---------- Quit gate ----------

#[derive(Default)]
pub struct QuitGate(Mutex<Option<mpsc::Sender<()>>>);

/// Asks the screen to save, waits for `flush_done` (at most QUIT_FLUSH_TIMEOUT), then exits.
/// Runs off the UI thread so the screen can keep working while we wait.
pub fn request_quit(app: &AppHandle) {
    let (tx, rx) = mpsc::channel();
    *app.state::<QuitGate>()
        .0
        .lock()
        .unwrap_or_else(|p| p.into_inner()) = Some(tx);
    let delivered = app.emit_to(crate::window::MAIN, FLUSH_EVENT, ()).is_ok();
    let handle = app.clone();
    std::thread::spawn(move || {
        if delivered {
            let _ = rx.recv_timeout(QUIT_FLUSH_TIMEOUT);
        }
        handle.exit(0);
    });
}

#[tauri::command]
pub fn flush_done(gate: State<'_, QuitGate>) {
    if let Some(tx) = gate.0.lock().unwrap_or_else(|p| p.into_inner()).take() {
        let _ = tx.send(());
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn conflict_error_carries_the_current_rev() {
        let e: CmdError = DbError::Conflict { current_rev: 7 }.into();
        assert_eq!(e.code, "conflict");
        assert!(e.message.contains("rev 7"));
    }

    #[test]
    fn errors_have_stable_codes_and_portuguese_messages() {
        let e: CmdError = DbError::TooLarge {
            bytes: 11 * 1_048_576,
            max: 10 * 1_048_576,
        }
        .into();
        assert_eq!(e.code, "too_large");
        assert!(e.message.contains("limite"));
        let e: CmdError = DbError::EmptyNote.into();
        assert_eq!(e.code, "empty");
    }
}
