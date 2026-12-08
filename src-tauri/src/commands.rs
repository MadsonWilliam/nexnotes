//! Commands the screen calls for notes, plus the "quit only after saving" gate.
//!
//! Note commands use `#[tauri::command(async)]` so SQLite never runs on the UI thread.

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};

use crate::db::{Db, DbError, notes, search, settings, tags, versions};

/// Dev/test override so automated runs never touch the owner's notes.
pub const DATA_DIR_ENV: &str = "NEXNOTES_DATA_DIR";
/// How long "Sair" waits for the screen to confirm its last save. Longer than
/// the screen's own wait (QUIT_FLUSH_WAIT_MS in App.tsx = 4 s), so the screen,
/// not this timer, decides; and the screen writes the emergency draft first.
pub const QUIT_FLUSH_TIMEOUT: Duration = Duration::from_secs(5);
pub const FLUSH_EVENT: &str = "nexnotes://flush";

/// The database, opened lazily: if opening fails (file locked by another
/// program, permission glitch), the next command tries again instead of
/// leaving the whole session without storage.
pub struct Storage {
    dir: Result<PathBuf, String>,
    db: Mutex<Option<Arc<Db>>>,
}

impl Storage {
    pub fn new(dir: Result<PathBuf, String>) -> Self {
        let s = Storage {
            dir,
            db: Mutex::new(None),
        };
        if let Err(e) = s.get() {
            eprintln!("NexNotes: banco indisponível: {}", e.message);
        }
        s
    }

    fn get(&self) -> Result<Arc<Db>, CmdError> {
        let mut slot = self.db.lock().unwrap_or_else(|p| p.into_inner());
        if let Some(db) = slot.as_ref() {
            return Ok(db.clone());
        }
        let unavailable = |message: String| CmdError {
            code: "unavailable",
            message,
        };
        let dir = self.dir.as_ref().map_err(|e| unavailable(e.clone()))?;
        let db = Arc::new(Db::open(dir).map_err(|e| unavailable(e.to_string()))?);
        *slot = Some(db.clone());
        Ok(db)
    }
}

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

fn db(s: &State<'_, Storage>) -> Result<Arc<Db>, CmdError> {
    s.get()
}

pub fn data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    if let Some(dir) = std::env::var_os(DATA_DIR_ENV).filter(|v| !v.is_empty()) {
        return Ok(PathBuf::from(dir));
    }
    app.path().app_data_dir().map_err(|e| e.to_string())
}

pub fn open_storage(app: &AppHandle) -> Storage {
    Storage::new(data_dir(app))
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
    // Retention (D-052): old Trash items and old versions. A failure here must not
    // stop the app from opening: it is retried on the next start.
    if let Err(e) = versions::purge(&db, crate::db::now_ms()) {
        eprintln!("NexNotes: limpeza da Lixeira adiada: {e}");
    }
    let path_str = |p: &Option<PathBuf>| p.as_ref().map(|p| p.display().to_string());
    Ok(Bootstrap {
        note: notes::last(&db)?,
        quarantined: path_str(&db.report.quarantined),
        pre_migration_backup: path_str(&db.report.pre_migration_backup),
        data_file: db.path.display().to_string(),
    })
}

#[tauri::command(async)]
pub fn note_open(storage: State<'_, Storage>, id: String) -> Result<notes::Note, CmdError> {
    Ok(notes::open(&*db(&storage)?, &id)?)
}

#[tauri::command(async)]
pub fn note_create(storage: State<'_, Storage>, body: String) -> Result<notes::Note, CmdError> {
    Ok(notes::create(&*db(&storage)?, &body)?)
}

#[tauri::command(async)]
pub fn note_save(
    storage: State<'_, Storage>,
    id: String,
    body: String,
    rev: i64,
) -> Result<notes::Saved, CmdError> {
    Ok(notes::save(&*db(&storage)?, &id, &body, rev)?)
}

#[tauri::command(async)]
pub fn note_list(
    storage: State<'_, Storage>,
    limit: u32,
    offset: u32,
) -> Result<Vec<notes::NoteSummary>, CmdError> {
    Ok(notes::list(&*db(&storage)?, limit, offset)?)
}

#[tauri::command(async)]
pub fn note_trash(storage: State<'_, Storage>, id: String) -> Result<(), CmdError> {
    Ok(notes::trash(&*db(&storage)?, &id)?)
}

#[tauri::command(async)]
pub fn note_restore(storage: State<'_, Storage>, id: String) -> Result<(), CmdError> {
    Ok(notes::restore(&*db(&storage)?, &id)?)
}

// ---------- M2: organization ----------

#[tauri::command(async)]
pub fn notes_search(
    storage: State<'_, Storage>,
    query: String,
    limit: u32,
) -> Result<Vec<search::Hit>, CmdError> {
    Ok(search::search(&*db(&storage)?, &query, limit)?)
}

#[tauri::command(async)]
pub fn notes_titles(storage: State<'_, Storage>) -> Result<Vec<notes::NoteSummary>, CmdError> {
    Ok(search::titles(&*db(&storage)?)?)
}

#[tauri::command(async)]
pub fn notes_tags(storage: State<'_, Storage>) -> Result<Vec<(String, i64)>, CmdError> {
    Ok(tags::all(&*db(&storage)?)?)
}

#[tauri::command(async)]
pub fn note_pin(storage: State<'_, Storage>, id: String, pinned: bool) -> Result<(), CmdError> {
    Ok(notes::set_pinned(&*db(&storage)?, &id, pinned)?)
}

#[tauri::command(async)]
pub fn note_duplicate(storage: State<'_, Storage>, id: String) -> Result<notes::Note, CmdError> {
    Ok(notes::duplicate(&*db(&storage)?, &id)?)
}

#[tauri::command(async)]
pub fn trash_list(
    storage: State<'_, Storage>,
    limit: u32,
    offset: u32,
) -> Result<Vec<notes::TrashedNote>, CmdError> {
    Ok(notes::trash_list(&*db(&storage)?, limit, offset)?)
}

#[tauri::command(async)]
pub fn note_delete_forever(storage: State<'_, Storage>, id: String) -> Result<(), CmdError> {
    Ok(notes::delete_forever(&*db(&storage)?, &id)?)
}

#[tauri::command(async)]
pub fn note_versions(
    storage: State<'_, Storage>,
    id: String,
) -> Result<Vec<versions::Version>, CmdError> {
    Ok(versions::list(&*db(&storage)?, &id)?)
}

#[tauri::command(async)]
pub fn note_version_restore(
    storage: State<'_, Storage>,
    id: String,
    version_id: i64,
    rev: i64,
) -> Result<notes::Saved, CmdError> {
    Ok(versions::restore(&*db(&storage)?, &id, version_id, rev)?)
}

/// Keeps the stored text before the editor rewrites it (M1 safety net).
#[tauri::command(async)]
pub fn note_snapshot(
    storage: State<'_, Storage>,
    id: String,
    body: String,
) -> Result<bool, CmdError> {
    Ok(versions::snapshot(
        &*db(&storage)?,
        &id,
        &body,
        versions::REASON_PRE_EDITOR,
    )?)
}

#[tauri::command(async)]
pub fn setting_get(storage: State<'_, Storage>, name: String) -> Result<Option<String>, CmdError> {
    Ok(settings::get(&*db(&storage)?, &name)?)
}

#[tauri::command(async)]
pub fn setting_set(
    storage: State<'_, Storage>,
    name: String,
    value: String,
) -> Result<(), CmdError> {
    Ok(settings::set(&*db(&storage)?, &name, &value)?)
}

// ---------- Window appearance ----------

/// Backdrop behind the (transparent) webview. Mica/Acrylic are Windows 11 effects;
/// on older Windows the call fails quietly and the window stays as it is.
#[tauri::command]
pub fn window_set_effect(
    window: tauri::WebviewWindow,
    effect: String,
    dark: bool,
) -> Result<(), CmdError> {
    use tauri::window::{Effect, EffectsBuilder};
    let fx = match effect.as_str() {
        "mica" => Some(if dark {
            Effect::MicaDark
        } else {
            Effect::MicaLight
        }),
        "acrylic" => Some(Effect::Acrylic),
        "none" => None,
        _ => {
            return Err(CmdError {
                code: "invalid",
                message: "efeito de janela desconhecido".into(),
            });
        }
    };
    let theme = Some(if dark {
        tauri::Theme::Dark
    } else {
        tauri::Theme::Light
    });
    let _ = window.set_theme(theme);
    let result = match fx {
        Some(e) => window.set_effects(EffectsBuilder::new().effect(e).build()),
        None => window.set_effects(None),
    };
    result.map_err(|e| CmdError {
        code: "effect",
        message: format!("não foi possível aplicar o efeito: {e}"),
    })
}

// ---------- Quit gate ----------

#[derive(Default)]
pub struct QuitGate {
    ack: Mutex<Option<mpsc::Sender<()>>>,
    quitting: AtomicBool,
}

impl QuitGate {
    /// Starts a quit. Returns None if one is already running: a second "Sair"
    /// (or tray + `--quit`) must not replace the sender, which would wake the
    /// first waiter with `Disconnected` and exit before the save finished.
    fn begin(&self) -> Option<mpsc::Receiver<()>> {
        if self.quitting.swap(true, Ordering::SeqCst) {
            return None;
        }
        let (tx, rx) = mpsc::channel();
        *self.ack.lock().unwrap_or_else(|p| p.into_inner()) = Some(tx);
        Some(rx)
    }

    fn done(&self) {
        if let Some(tx) = self.ack.lock().unwrap_or_else(|p| p.into_inner()).take() {
            let _ = tx.send(());
        }
    }
}

/// Asks the screen to save, waits for `flush_done` (at most QUIT_FLUSH_TIMEOUT), then exits.
/// Runs off the UI thread so the screen can keep working while we wait.
pub fn request_quit(app: &AppHandle) {
    let Some(rx) = app.state::<QuitGate>().begin() else {
        return; // already quitting
    };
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
    gate.done();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn second_quit_request_does_not_cut_the_first_wait_short() {
        let gate = QuitGate::default();
        let rx = gate.begin().expect("first quit starts");
        assert!(gate.begin().is_none(), "second quit is ignored");
        // The first waiter must still be waiting (not Disconnected).
        assert!(matches!(rx.try_recv(), Err(mpsc::TryRecvError::Empty)));
        gate.done();
        assert!(rx.try_recv().is_ok());
    }

    #[test]
    fn storage_reopens_after_a_transient_lock() {
        let dir = tempfile::tempdir().unwrap();
        let holder = Db::open(dir.path()).unwrap(); // "another program" holds the file
        let storage = Storage::new(Ok(dir.path().to_path_buf()));
        let e = storage.get().err().expect("locked at startup");
        assert_eq!(e.code, "unavailable");
        drop(holder);
        let db = storage.get().expect("reopened on the next command");
        notes::create(&db, "voltou a salvar").unwrap();
    }

    #[test]
    fn storage_without_a_data_folder_reports_unavailable() {
        let storage = Storage::new(Err("sem pasta de dados".into()));
        assert_eq!(storage.get().err().unwrap().code, "unavailable");
    }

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
