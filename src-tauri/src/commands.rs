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

    /// Closes the database, runs `f` on the data folder, then opens it again
    /// (restore, M4). Waits up to 3 s for commands still using it; meanwhile no
    /// new command can take it.
    pub fn with_closed<T>(
        &self,
        f: impl FnOnce(&std::path::Path) -> Result<T, DbError>,
    ) -> Result<T, CmdError> {
        let dir = self
            .dir
            .as_ref()
            .map_err(|e| CmdError::new("unavailable", e.clone()))?
            .clone();
        let mut slot = self.db.lock().unwrap_or_else(|p| p.into_inner());
        if let Some(mut arc) = slot.take() {
            let deadline = std::time::Instant::now() + Duration::from_secs(3);
            loop {
                match Arc::try_unwrap(arc) {
                    Ok(db) => {
                        drop(db); // closes the connection (SQLite checkpoints the WAL)
                        break;
                    }
                    Err(still_used) => {
                        if std::time::Instant::now() >= deadline {
                            *slot = Some(still_used);
                            return Err(CmdError::new(
                                "busy",
                                "o banco de notas ainda está sendo usado (um backup ou uma gravação). Tente de novo em alguns segundos.",
                            ));
                        }
                        arc = still_used;
                        std::thread::sleep(Duration::from_millis(20));
                    }
                }
            }
        }
        let result = f(&dir);
        drop(slot);
        let reopened = self.get();
        let value = result?;
        reopened?;
        Ok(value)
    }

    pub fn get(&self) -> Result<Arc<Db>, CmdError> {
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

impl CmdError {
    pub fn message(&self) -> &str {
        &self.message
    }

    pub fn new(code: &'static str, message: impl Into<String>) -> Self {
        CmdError {
            code,
            message: message.into(),
        }
    }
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

pub fn data_dir<R: tauri::Runtime>(app: &AppHandle<R>) -> Result<PathBuf, String> {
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
    // Economy mode may have closed the window: then everything was saved already.
    let delivered = app.get_webview_window(crate::window::MAIN).is_some()
        && app.emit_to(crate::window::MAIN, FLUSH_EVENT, ()).is_ok();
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

// ---------- Preferences the Rust side applies (M3) ----------

use crate::prefs::{self, Hotkeys, SystemPrefs, WindowPrefs};
use crate::shell::{HotkeyStatus, shell};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PrefsView {
    /// Show the welcome screen (first start on this install).
    first_run: bool,
    hotkeys: Hotkeys,
    window: WindowPrefs,
    system: SystemPrefs,
    global: Option<HotkeyStatus>,
    capture: Option<HotkeyStatus>,
    /// Set when NEXNOTES_HOTKEY (tests) overrides the saved shortcut.
    override_global: Option<String>,
    autostart_error: Option<String>,
}

fn prefs_view(app: &AppHandle) -> PrefsView {
    let s = shell(app);
    let s = s.lock();
    PrefsView {
        first_run: s.first_run,
        hotkeys: s.hotkeys.clone(),
        window: s.window.clone(),
        system: s.system.clone(),
        global: s.global.clone(),
        capture: s.capture.clone(),
        override_global: s.override_global.clone(),
        autostart_error: s.autostart_error.clone(),
    }
}

fn invalid(message: impl Into<String>) -> CmdError {
    CmdError {
        code: "invalid",
        message: message.into(),
    }
}

#[tauri::command]
pub fn prefs_get(app: AppHandle) -> PrefsView {
    prefs_view(&app)
}

/// The welcome screen was finished (or closed): never shown again by itself.
#[tauri::command(async)]
pub fn onboarding_done(app: AppHandle, storage: State<'_, Storage>) -> Result<PrefsView, CmdError> {
    settings::set(
        &*db(&storage)?,
        crate::shell::ONBOARDING,
        r#"{"done":true,"version":1}"#,
    )?;
    shell(&app).lock().first_run = false;
    Ok(prefs_view(&app))
}

/// Same keys on this keyboard (not just the same text).
fn same_shortcut(a: &str, b: &str) -> bool {
    use crate::hotkey::{parse, physical};
    match (parse(a), parse(b)) {
        (Ok(x), Ok(y)) => x == y || matches!((physical(x), physical(y)), (Ok(p), Ok(q)) if p == q),
        _ => false,
    }
}

/// Changes the global shortcuts. They are registered first; only if Windows
/// accepts them is the choice saved (a shortcut another program holds is
/// refused with a clear message and the old one keeps working).
#[tauri::command(async)]
pub fn prefs_set_hotkeys(
    app: AppHandle,
    storage: State<'_, Storage>,
    hotkeys: Hotkeys,
) -> Result<PrefsView, CmdError> {
    use crate::hotkey::Slot;
    let new = prefs::parse_hotkeys(Some(&serde_json::to_string(&hotkeys).unwrap_or_default()));
    let sh = shell(&app);
    let (old, overridden, global_failed, capture_failed) = {
        let s = sh.lock();
        let failed = |st: &Option<HotkeyStatus>| st.as_ref().is_some_and(|x| x.error.is_some());
        (
            s.hotkeys.clone(),
            s.override_global.clone(),
            failed(&s.global),
            failed(&s.capture),
        )
    };
    let effective_global = overridden.clone().unwrap_or_else(|| new.global.clone());
    if let Some(c) = &new.capture
        && (same_shortcut(c, &new.global) || same_shortcut(c, &effective_global))
    {
        return Err(invalid(
            "A captura rápida precisa de um atalho diferente do atalho de abrir.",
        ));
    }
    let db = db(&storage)?;
    let hotkey_err = |message: String| CmdError {
        code: "hotkey",
        message,
    };
    // Also when unchanged but it failed before: the other program may have let go
    // of it, and "Usar" tries again without restarting (review M3-2).
    let global_try =
        overridden.is_none() && (!same_shortcut(&new.global, &old.global) || global_failed);
    if global_try {
        sh.register(Slot::Main, Some(&new.global))
            .map_err(hotkey_err)?;
    }
    let capture_try = new.capture != old.capture || (capture_failed && new.capture.is_some());
    if capture_try && let Err(m) = sh.register(Slot::Capture, new.capture.as_deref()) {
        if global_try {
            // Back to what really worked before; if the old one never registered,
            // leave the slot empty so Windows, the state and the database agree (review M3-3).
            let back = (!global_failed).then_some(old.global.as_str());
            let _ = sh.register(Slot::Main, back);
        }
        return Err(hotkey_err(m));
    }
    prefs::save(&db, prefs::HOTKEYS, &new)?;
    {
        let mut s = sh.lock();
        if global_try {
            s.global = Some(HotkeyStatus {
                shortcut: new.global.clone(),
                error: None,
            });
        }
        if capture_try {
            s.capture = new.capture.clone().map(|c| HotkeyStatus {
                shortcut: c,
                error: None,
            });
        }
        s.hotkeys = new;
    }
    crate::update_tray_tooltip(&app);
    Ok(prefs_view(&app))
}

/// Synchronous on purpose: quick clicks are saved and applied in order (review M3-6).
#[tauri::command]
pub fn prefs_set_window(
    app: AppHandle,
    storage: State<'_, Storage>,
    window: WindowPrefs,
) -> Result<PrefsView, CmdError> {
    prefs::save(&*db(&storage)?, prefs::WINDOW, &window)?;
    shell(&app).lock().window = window;
    if let Some(w) = app.get_webview_window(crate::window::MAIN) {
        crate::window::apply_window_prefs(&app, &w);
    }
    Ok(prefs_view(&app))
}

/// Synchronous on purpose: quick clicks are saved and applied in order (review M3-6).
#[tauri::command]
pub fn prefs_set_system(
    app: AppHandle,
    storage: State<'_, Storage>,
    system: SystemPrefs,
) -> Result<PrefsView, CmdError> {
    let system = prefs::parse_system(Some(&serde_json::to_string(&system).unwrap_or_default()));
    prefs::save(&*db(&storage)?, prefs::SYSTEM, &system)?;
    let sh = shell(&app);
    sh.lock().system = system;
    sh.sync_autostart();
    let hidden = app
        .get_webview_window(crate::window::MAIN)
        .is_some_and(|w| !w.is_visible().unwrap_or(true));
    sh.arm_economy(hidden);
    Ok(prefs_view(&app))
}

/// Economy mode: the screen saved (or could not). Only a confirmed save closes the window.
#[tauri::command]
pub fn unload_ready(app: AppHandle, generation: u64, saved: bool) {
    if !saved {
        return; // something is not on disk yet: keep the screen, try again next time
    }
    let h = app.clone();
    let _ = app.run_on_main_thread(move || crate::window::unload(&h, generation));
}

#[tauri::command]
pub fn pending_action_take(app: AppHandle) -> Option<String> {
    shell(&app).take_action().map(str::to_string)
}

#[tauri::command]
pub fn open_data_dir(app: AppHandle) -> Result<(), CmdError> {
    use tauri_plugin_opener::OpenerExt;
    let dir = shell(&app)
        .data_dir()
        .cloned()
        .ok_or_else(|| invalid("A pasta dos dados não foi encontrada."))?;
    app.opener()
        .open_path(dir.display().to_string(), None::<&str>)
        .map_err(|e| invalid(format!("Não foi possível abrir a pasta: {e}")))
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
