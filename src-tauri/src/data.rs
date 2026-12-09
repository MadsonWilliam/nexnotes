//! M4 glue: daily backups, the extra backup folder, restore, export and import.
//! The file work lives in `db::backup` and `db::transfer`; this module decides
//! when it runs and talks to the screen.

use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, Runtime};
use tauri_plugin_dialog::DialogExt;

use crate::commands::{CmdError, Storage};
use crate::db::backup::{self, Entry, Kind};
use crate::db::transfer::{self, Exported, Imported};
use crate::db::{DB_FILE, Db, DbError, now_ms, settings};

const PREF: &str = "backup";
/// Sub-folder created inside the folder the user picks (OneDrive root, a pendrive…),
/// so our files never mix with theirs.
const EXTRA_SUBDIR: &str = "NexNotes backups";

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct BackupPrefs {
    /// Extra folder for a second copy of each daily backup (off by default).
    pub extra_dir: Option<String>,
}

#[derive(Default)]
pub struct Backups {
    running: AtomicBool,
    state: Mutex<BackupState>,
}

#[derive(Default, Clone)]
struct BackupState {
    prefs: BackupPrefs,
    loaded: bool,
    error: Option<String>,
    extra_error: Option<String>,
    /// When the last automatic copy failed: wait before trying again (review M4-S3).
    failed_at: Option<i64>,
}

/// After a failed copy (disk full…), the next automatic try waits this long.
const RETRY_AFTER_MS: i64 = 6 * 3_600_000;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupView {
    entries: Vec<Entry>,
    /// Copies in the extra folder that are not on this PC (a new PC restoring from OneDrive).
    extra_entries: Vec<Entry>,
    extra_dir: Option<String>,
    error: Option<String>,
    extra_error: Option<String>,
    folder: Option<String>,
}

fn err(code: &'static str, message: impl Into<String>) -> CmdError {
    CmdError::new(code, message)
}

fn data_dir<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, CmdError> {
    crate::commands::data_dir(app).map_err(|e| err("unavailable", e))
}

fn backups_dir<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, CmdError> {
    Ok(data_dir(app)?.join(backup::DIR))
}

fn db<R: Runtime>(app: &AppHandle<R>) -> Result<std::sync::Arc<Db>, CmdError> {
    app.state::<Storage>().get()
}

impl Backups {
    fn lock(&self) -> std::sync::MutexGuard<'_, BackupState> {
        self.state.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn prefs(&self, db: &Db) -> BackupPrefs {
        let mut s = self.lock();
        if !s.loaded {
            s.prefs = crate::prefs::parse(settings::get(db, PREF).ok().flatten().as_deref());
            s.loaded = true;
        }
        s.prefs.clone()
    }
}

fn view(app: &AppHandle) -> BackupView {
    let b = app.state::<Backups>();
    let s = b.lock().clone();
    let dir = backups_dir(app).ok();
    let entries = dir.as_deref().map(backup::list).unwrap_or_default();
    let extra_entries = s
        .prefs
        .extra_dir
        .as_deref()
        .map(|x| {
            backup::list(Path::new(x))
                .into_iter()
                .filter(|e| !entries.iter().any(|l| l.name == e.name))
                .collect()
        })
        .unwrap_or_default();
    BackupView {
        entries,
        extra_entries,
        extra_dir: s.prefs.extra_dir,
        error: s.error,
        extra_error: s.extra_error,
        folder: dir.map(|d| d.display().to_string()),
    }
}

/// Makes a checked copy now, rotates, and mirrors it to the extra folder.
/// One at a time; the screen's saves wait only while SQLite copies (VACUUM INTO).
fn run<R: Runtime>(app: &AppHandle<R>, force: bool) -> Result<Option<Entry>, CmdError> {
    let b = app.state::<Backups>();
    if b.running.swap(true, Ordering::SeqCst) {
        return Ok(None);
    }
    let result = (|| {
        let dir = backups_dir(app)?;
        let now = now_ms();
        if !force && !backup::due(&dir, now) {
            return Ok(None);
        }
        let db = db(app)?;
        let prefs = b.prefs(&db);
        let entry = backup::create(&db, &dir, Kind::Auto, now);
        drop(db);
        let entry = match entry {
            Ok(e) => e,
            Err(e) => {
                let mut s = b.lock();
                s.error = Some(format!(
                    "O backup de hoje falhou: {e}. O anterior continua guardado."
                ));
                s.failed_at = Some(now);
                return Err(e.into());
            }
        };
        backup::rotate(&dir, now);
        {
            let mut s = b.lock();
            s.error = None;
            s.failed_at = None;
        }
        if let Some(extra) = prefs.extra_dir.as_deref() {
            let extra = Path::new(extra);
            let r = backup::copy_to(&entry, extra).map(|_| backup::rotate(extra, now));
            b.lock().extra_error = r.err().map(|e| {
                format!("A cópia na pasta extra falhou ({e}). Ela está conectada? A cópia no PC foi feita.")
            });
        }
        Ok(Some(entry))
    })();
    b.running.store(false, Ordering::SeqCst);
    result
}

/// A daily copy if due, off the calling thread (called at start and on hide).
pub fn maybe_daily<R: Runtime>(app: &AppHandle<R>) {
    let now = now_ms();
    let failed_at = app.state::<Backups>().lock().failed_at;
    if failed_at.is_some_and(|t| (0..RETRY_AFTER_MS).contains(&(now - t))) {
        return; // failed a moment ago: don't hammer a full disk on every hide
    }
    let Ok(dir) = backups_dir(app) else { return };
    if !backup::due(&dir, now) {
        return;
    }
    let app = app.clone();
    std::thread::spawn(move || {
        let _ = run(&app, false);
    });
}

#[tauri::command(async)]
pub fn backup_status(app: AppHandle) -> BackupView {
    if let Ok(db) = db(&app) {
        app.state::<Backups>().prefs(&db);
    }
    view(&app)
}

#[tauri::command(async)]
pub fn backup_now(app: AppHandle) -> Result<BackupView, CmdError> {
    if run(&app, true)?.is_none() {
        // Another copy is being made right now: say so instead of "done" (review M4-R9).
        return Err(err(
            "busy",
            "um backup já está sendo feito agora. Veja a lista em instantes.",
        ));
    }
    Ok(view(&app))
}

/// Number of notes in a backup (opens it read-only and checks it).
#[tauri::command(async)]
pub fn backup_inspect(app: AppHandle, name: String) -> Result<i64, CmdError> {
    let dir = backups_dir(&app)?;
    let extra = app.state::<Backups>().lock().prefs.extra_dir.clone();
    let e = backup::find(&dir, &name)
        .or_else(|| extra.and_then(|x| backup::find(Path::new(&x), &name)))
        .ok_or_else(|| err("not_found", "backup não encontrado"))?;
    Ok(backup::verify(&e.path)?)
}

fn pick_folder(app: &AppHandle, title: &str) -> Option<PathBuf> {
    let mut d = app.dialog().file().set_title(title);
    // Parent = our window: the dialog stays above it even with "sempre por cima".
    if let Some(w) = app.get_webview_window(crate::window::MAIN) {
        d = d.set_parent(&w);
    }
    d.blocking_pick_folder()?.into_path().ok()
}

#[tauri::command(async)]
pub fn backup_choose_extra(app: AppHandle) -> Result<Option<BackupView>, CmdError> {
    let Some(picked) = pick_folder(&app, "Pasta para a cópia extra dos backups") else {
        return Ok(None);
    };
    let dir = if picked.file_name().is_some_and(|n| n == EXTRA_SUBDIR) {
        picked
    } else {
        picked.join(EXTRA_SUBDIR)
    };
    std::fs::create_dir_all(&dir)
        .map_err(|e| err("io", format!("Não foi possível usar essa pasta: {e}")))?;
    let db = db(&app)?;
    let prefs = BackupPrefs {
        extra_dir: Some(dir.display().to_string()),
    };
    crate::prefs::save(&db, PREF, &prefs)?;
    drop(db);
    {
        let b = app.state::<Backups>();
        let mut s = b.lock();
        s.prefs = prefs;
        s.loaded = true;
        s.extra_error = None;
    }
    // Fill it right away: with today's copy if there is one, else a fresh one.
    let newest = backups_dir(&app)
        .ok()
        .and_then(|d| backup::list(&d).into_iter().find(|e| e.kind == Kind::Auto));
    match newest {
        Some(e) => {
            if let Err(x) = backup::copy_to(&e, &dir) {
                app.state::<Backups>().lock().extra_error =
                    Some(format!("A cópia na pasta extra falhou ({x})."));
            }
        }
        None => {
            run(&app, true)?;
        }
    }
    Ok(Some(view(&app)))
}

#[tauri::command(async)]
pub fn backup_clear_extra(app: AppHandle) -> Result<BackupView, CmdError> {
    let db = db(&app)?;
    crate::prefs::save(&db, PREF, &BackupPrefs::default())?;
    let b = app.state::<Backups>();
    let mut s = b.lock();
    s.prefs = BackupPrefs::default();
    s.loaded = true;
    s.extra_error = None;
    drop(s);
    Ok(view(&app))
}

/// Every setting (`setting.*` in app_state), to keep them across a restore:
/// a restore brings the NOTES back; the settings stay as they are now (D-067).
fn all_settings(db: &Db) -> Vec<(String, String)> {
    let conn = db.conn();
    let Ok(mut stmt) = conn.prepare("SELECT key, value FROM app_state WHERE key LIKE 'setting.%'")
    else {
        return Vec::new();
    };
    stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
        .map(|rows| rows.flatten().collect())
        .unwrap_or_default()
}

/// One transaction: a crash halfway never leaves the settings empty (review M4-S5).
fn put_settings(db: &Db, rows: &[(String, String)]) -> Result<(), DbError> {
    let mut conn = db.conn();
    let tx = conn.transaction()?;
    tx.execute("DELETE FROM app_state WHERE key LIKE 'setting.%'", [])?;
    for (k, v) in rows {
        tx.execute(
            "INSERT INTO app_state (key, value) VALUES (?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            [k, v],
        )?;
    }
    tx.commit()?;
    Ok(())
}

/// Restores a backup. The screen has saved and stopped first; it reloads after.
/// The current database becomes a backup BEFORE anything changes.
#[tauri::command(async)]
pub fn backup_restore(app: AppHandle, name: String) -> Result<(), CmdError> {
    let dir = data_dir(&app)?;
    let extra = {
        let b = app.state::<Backups>();
        if let Ok(db) = db(&app) {
            b.prefs(&db);
        }
        b.lock().prefs.extra_dir.clone()
    };
    restore(
        &app.state::<Storage>(),
        &dir,
        &name,
        extra.as_deref().map(Path::new),
    )?;
    app.state::<Backups>().lock().loaded = false;
    Ok(())
}

/// The restore itself, without the window (tested below).
pub fn restore(
    storage: &Storage,
    dir: &Path,
    name: &str,
    extra: Option<&Path>,
) -> Result<(), CmdError> {
    let bdir = dir.join(backup::DIR);
    // From this PC's backups, or from the extra folder (a new PC restoring from OneDrive).
    let chosen = backup::find(&bdir, name)
        .or_else(|| extra.and_then(|x| backup::find(x, name)))
        .ok_or_else(|| err("not_found", "backup não encontrado"))?;
    backup::verify(&chosen.path)?;
    let current_settings = storage.get().ok().map(|db| all_settings(&db));

    // Everything below runs with the database CLOSED: no save can land between
    // keeping the current state and the swap (review M4-R1).
    let mut swapped = false;
    let result = storage.with_closed(|dir| {
        let io = |e: std::io::Error| DbError::Io(e.to_string());
        // A. The chosen copy, checked, next to the database.
        let tmp = dir.join(RESTORING);
        let _ = std::fs::remove_file(&tmp);
        std::fs::copy(&chosen.path, &tmp).map_err(io)?;
        if let Err(e) = backup::verify(&tmp) {
            let _ = std::fs::remove_file(&tmp);
            return Err(e);
        }
        // B. The current database MOVES aside as it is, with its WAL files if any:
        //    nothing is deleted and nothing is lost (review M4-S1, R6).
        std::fs::create_dir_all(dir.join(backup::DIR)).map_err(io)?;
        let aside = dir
            .join(backup::DIR)
            .join(format!("antes-de-restaurar-{}.db", backup::stamp(now_ms())));
        let moved = move_db(&dir.join(DB_FILE), &aside).inspect_err(|_| {
            let _ = std::fs::remove_file(&tmp);
        })?;
        // C. Swap. If it fails, the current database goes back where it was.
        if let Err(e) = std::fs::rename(&tmp, dir.join(DB_FILE)) {
            for (from, to) in moved.iter().rev() {
                let _ = std::fs::rename(to, from);
            }
            let _ = std::fs::remove_file(&tmp);
            return Err(io(e));
        }
        swapped = true;
        Ok(())
    });
    if let Err(e) = result {
        if swapped {
            // The file WAS swapped; only reopening failed. Say so (the screen reloads).
            return Err(err(
                "restored_not_reopened",
                format!(
                    "o backup foi restaurado, mas o banco não abriu de novo ({}). Feche e abra o NexNotes.",
                    e.message()
                ),
            ));
        }
        return Err(e);
    }
    // The settings stay as they were (only the notes come back).
    let db = storage.get()?;
    match current_settings {
        Some(rows) => put_settings(&db, &rows)?,
        // The current file could not be read: the backup's settings stay, except the
        // extra folder: a copy from another PC must not send this PC's backups
        // somewhere (review M4-S6).
        None => crate::prefs::save(&db, PREF, &BackupPrefs::default())?,
    }
    Ok(())
}

const RESTORING: &str = "nexnotes.db.restaurando";

/// Renames `db` and its `-wal`/`-shm` (if present) to `to`, `to-wal`, `to-shm`.
/// Returns what moved (to undo it). A missing database (clean install) moves nothing.
fn move_db(db: &Path, to: &Path) -> Result<Vec<(PathBuf, PathBuf)>, DbError> {
    let mut moved = Vec::new();
    for side in ["", "-wal", "-shm"] {
        let from = PathBuf::from(format!("{}{side}", db.display()));
        if !from.exists() {
            continue;
        }
        let dest = PathBuf::from(format!("{}{side}", to.display()));
        if let Err(e) = std::fs::rename(&from, &dest) {
            for (f, t) in moved.iter().rev() {
                let _ = std::fs::rename(t, f);
            }
            return Err(DbError::Io(e.to_string()));
        }
        moved.push((from, dest));
    }
    Ok(moved)
}

#[tauri::command(async)]
pub fn export_all(app: AppHandle) -> Result<Option<Exported>, CmdError> {
    let Some(parent) = pick_folder(&app, "Onde criar a pasta com as notas") else {
        return Ok(None);
    };
    let label = format!("NexNotes {}", export_label(now_ms()));
    Ok(Some(transfer::export_all(&*db(&app)?, &parent, &label)?))
}

/// "2026-12-09 1412" (UTC, like the backups).
fn export_label(ms: i64) -> String {
    let s = backup::stamp(ms); // 20261209-141230
    format!("{}-{}-{} {}", &s[0..4], &s[4..6], &s[6..8], &s[9..13])
}

#[tauri::command(async)]
pub fn import_notes(app: AppHandle) -> Result<Option<Imported>, CmdError> {
    let mut d = app
        .dialog()
        .file()
        .set_title("Arquivos para importar como notas")
        .add_filter("Markdown e texto", &["md", "markdown", "txt"]);
    if let Some(w) = app.get_webview_window(crate::window::MAIN) {
        d = d.set_parent(&w);
    }
    let Some(files) = d.blocking_pick_files() else {
        return Ok(None);
    };
    let files: Vec<PathBuf> = files
        .into_iter()
        .filter_map(|f| f.into_path().ok())
        .collect();
    Ok(Some(transfer::import_files(&*db(&app)?, &files)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::notes;

    fn titles(storage: &Storage) -> Vec<String> {
        notes::list(&storage.get().unwrap(), 100, 0)
            .unwrap()
            .into_iter()
            .map(|n| n.title)
            .collect()
    }

    #[test]
    fn restore_brings_notes_back_keeps_settings_and_keeps_the_current_state() {
        let dir = tempfile::tempdir().unwrap();
        let storage = Storage::new(Ok(dir.path().to_path_buf()));
        let bdir = dir.path().join(backup::DIR);
        let db = storage.get().unwrap();
        notes::create(&db, "Antiga").unwrap();
        settings::set(&db, "appearance", r#"{"mode":"dark"}"#).unwrap();
        let old = backup::create(&db, &bdir, Kind::Auto, 1_796_825_550_000).unwrap();
        // After the backup: a new note and a changed setting.
        notes::create(&db, "Nova depois do backup").unwrap();
        settings::set(&db, "appearance", r#"{"mode":"light"}"#).unwrap();
        drop(db);

        restore(&storage, dir.path(), &old.name, None).unwrap();

        assert_eq!(titles(&storage), ["Antiga"], "the notes of the backup");
        let db = storage.get().unwrap();
        assert_eq!(
            settings::get(&db, "appearance").unwrap().as_deref(),
            Some(r#"{"mode":"light"}"#),
            "settings stay as they are now"
        );
        // The state before the restore was kept, checked, and has the newer note.
        let before = backup::list(&bdir)
            .into_iter()
            .find(|e| e.kind == Kind::BeforeRestore)
            .expect("copy of the state before restoring");
        assert_eq!(backup::verify(&before.path).unwrap(), 2);
    }

    #[test]
    fn restore_refuses_names_outside_the_backups_folder_and_bad_files() {
        let dir = tempfile::tempdir().unwrap();
        let storage = Storage::new(Ok(dir.path().to_path_buf()));
        notes::create(&storage.get().unwrap(), "Fica").unwrap();
        let bdir = dir.path().join(backup::DIR);
        std::fs::create_dir_all(&bdir).unwrap();
        std::fs::write(bdir.join("nexnotes-20261209-141230.db"), vec![0xA5u8; 4096]).unwrap();
        assert!(restore(&storage, dir.path(), "nexnotes-20261209-141230.db", None).is_err());
        assert!(restore(&storage, dir.path(), r"..\nexnotes.db", None).is_err());
        assert_eq!(titles(&storage), ["Fica"], "nothing changed");
    }

    #[test]
    fn restore_on_a_clean_machine() {
        // A backup from another PC copied into the backups folder of an empty install.
        let src = tempfile::tempdir().unwrap();
        let s1 = Storage::new(Ok(src.path().to_path_buf()));
        notes::create(&s1.get().unwrap(), "Do PC antigo").unwrap();
        let e = backup::create(
            &s1.get().unwrap(),
            &src.path().join("b"),
            Kind::Auto,
            1_796_825_550_000,
        )
        .unwrap();

        let clean = tempfile::tempdir().unwrap();
        let s2 = Storage::new(Ok(clean.path().to_path_buf()));
        let bdir = clean.path().join(backup::DIR);
        std::fs::create_dir_all(&bdir).unwrap();
        std::fs::copy(&e.path, bdir.join(&e.name)).unwrap();
        restore(&s2, clean.path(), &e.name, None).unwrap();
        assert_eq!(titles(&s2), ["Do PC antigo"]);
    }

    #[test]
    fn restore_from_the_extra_folder_on_a_new_pc() {
        let old_pc = tempfile::tempdir().unwrap();
        let s1 = Storage::new(Ok(old_pc.path().to_path_buf()));
        notes::create(&s1.get().unwrap(), "Do PC antigo").unwrap();
        let onedrive = old_pc.path().join("OneDrive");
        let e =
            backup::create(&s1.get().unwrap(), &onedrive, Kind::Auto, 1_796_825_550_000).unwrap();

        let new_pc = tempfile::tempdir().unwrap();
        let s2 = Storage::new(Ok(new_pc.path().to_path_buf()));
        notes::create(&s2.get().unwrap(), "Nova no PC novo").unwrap();
        restore(&s2, new_pc.path(), &e.name, Some(&onedrive)).unwrap();
        assert_eq!(titles(&s2), ["Do PC antigo"]);
        // what was on the new PC was kept
        let kept = backup::list(&new_pc.path().join(backup::DIR));
        assert_eq!(kept.len(), 1);
        assert_eq!(backup::verify(&kept[0].path).unwrap(), 1);
    }

    #[test]
    fn moving_a_database_aside_takes_its_wal_files_and_can_be_undone() {
        let dir = tempfile::tempdir().unwrap();
        let db = dir.path().join("nexnotes.db");
        for (side, body) in [("", "db"), ("-wal", "wal"), ("-shm", "shm")] {
            std::fs::write(format!("{}{side}", db.display()), body).unwrap();
        }
        let aside = dir.path().join("aside.db");
        let moved = move_db(&db, &aside).unwrap();
        assert_eq!(moved.len(), 3);
        assert_eq!(
            std::fs::read_to_string(format!("{}-wal", aside.display())).unwrap(),
            "wal"
        );
        assert!(!db.exists());
        // nothing there (clean install): nothing moves, no error
        assert!(
            move_db(&dir.path().join("none.db"), &dir.path().join("x.db"))
                .unwrap()
                .is_empty()
        );
    }

    #[test]
    fn restore_waits_for_a_command_still_using_the_database() {
        let dir = tempfile::tempdir().unwrap();
        let storage = std::sync::Arc::new(Storage::new(Ok(dir.path().to_path_buf())));
        let db = storage.get().unwrap();
        notes::create(&db, "Antiga").unwrap();
        let e = backup::create(
            &db,
            &dir.path().join(backup::DIR),
            Kind::Auto,
            1_796_825_550_000,
        )
        .unwrap();
        // "A command" holds the database for 200 ms, then lets go.
        let held = db.clone();
        drop(db);
        let t = std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_millis(200));
            drop(held);
        });
        restore(&storage, dir.path(), &e.name, None).unwrap();
        t.join().unwrap();
        assert_eq!(titles(&storage), ["Antiga"]);
    }

    #[test]
    fn export_folder_label() {
        assert_eq!(export_label(1_796_825_550_000), "2026-12-09 1412");
    }
}
