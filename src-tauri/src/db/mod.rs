//! Local storage: one SQLite file per user, opened once, guarded by a mutex.
//!
//! Safety choices (E02, Crítica):
//! - WAL + synchronous=FULL: a save returns only after it is on disk.
//! - locking_mode=EXCLUSIVE: a second process can never write the same file.
//! - A corrupt file is renamed and kept, never deleted.

pub mod migrations;
pub mod notes;

use std::fmt;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};
use std::time::{SystemTime, UNIX_EPOCH};

use rusqlite::{Connection, ErrorCode, OpenFlags};

pub const DB_FILE: &str = "nexnotes.db";

#[derive(Debug)]
pub enum DbError {
    Sqlite(rusqlite::Error),
    Io(String),
    NewerSchema { found: i64, supported: i64 },
    InUse,
    NotFound,
    InTrash,
    Conflict { current_rev: i64 },
    EmptyNote,
    TooLarge { bytes: usize, max: usize },
}

impl From<rusqlite::Error> for DbError {
    fn from(e: rusqlite::Error) -> Self {
        if matches!(
            e.sqlite_error_code(),
            Some(ErrorCode::DatabaseBusy | ErrorCode::DatabaseLocked)
        ) {
            return DbError::InUse;
        }
        DbError::Sqlite(e)
    }
}

impl DbError {
    /// Stable code for the screen.
    pub fn code(&self) -> &'static str {
        match self {
            Self::Sqlite(_) => "db",
            Self::Io(_) => "io",
            Self::NewerSchema { .. } => "newer_schema",
            Self::InUse => "in_use",
            Self::NotFound => "not_found",
            Self::InTrash => "in_trash",
            Self::Conflict { .. } => "conflict",
            Self::EmptyNote => "empty",
            Self::TooLarge { .. } => "too_large",
        }
    }
}

impl fmt::Display for DbError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Sqlite(e) => write!(f, "erro no banco de notas: {e}"),
            Self::Io(e) => write!(f, "erro ao acessar a pasta de dados: {e}"),
            Self::NewerSchema { found, supported } => write!(
                f,
                "as notas foram gravadas por uma versão mais nova do NexNotes (banco v{found}, esta versão entende até v{supported}). Atualize o app."
            ),
            Self::InUse => write!(
                f,
                "o banco de notas está em uso por outro processo do NexNotes"
            ),
            Self::NotFound => write!(f, "nota não encontrada"),
            Self::InTrash => write!(f, "a nota está na Lixeira"),
            Self::Conflict { .. } => write!(f, "a nota mudou em outro lugar"),
            Self::EmptyNote => write!(f, "nota vazia não é salva"),
            Self::TooLarge { bytes, max } => write!(
                f,
                "a nota passou do limite ({:.1} MB de {:.0} MB)",
                *bytes as f64 / 1_048_576.0,
                *max as f64 / 1_048_576.0
            ),
        }
    }
}

impl std::error::Error for DbError {}

pub fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

/// What happened while opening, for the screen to tell the user.
#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub struct OpenReport {
    /// The unreadable file was moved here (kept, never deleted).
    pub quarantined: Option<PathBuf>,
    /// Copy made before migrating.
    pub pre_migration_backup: Option<PathBuf>,
}

pub struct Db {
    conn: Mutex<Connection>,
    pub path: PathBuf,
    pub report: OpenReport,
}

impl Db {
    pub fn conn(&self) -> MutexGuard<'_, Connection> {
        // A panic while holding the lock must not lock everyone out forever.
        self.conn.lock().unwrap_or_else(|p| p.into_inner())
    }

    /// Opens (creating if needed) `dir/nexnotes.db`, recovering from a corrupt file.
    pub fn open(dir: &Path) -> Result<Db, DbError> {
        std::fs::create_dir_all(dir).map_err(|e| DbError::Io(e.to_string()))?;
        let path = dir.join(DB_FILE);
        let mut report = OpenReport::default();

        let mut conn = match open_checked(&path) {
            Ok(c) => c,
            Err(OpenFailure::Corrupt) => {
                report.quarantined = Some(quarantine(&path)?);
                open_checked(&path).map_err(OpenFailure::into_db_error)?
            }
            Err(other) => return Err(other.into_db_error()),
        };
        report.pre_migration_backup = migrations::migrate(&mut conn, dir)?;
        Ok(Db {
            conn: Mutex::new(conn),
            path,
            report,
        })
    }
}

enum OpenFailure {
    Corrupt,
    Other(DbError),
}

impl OpenFailure {
    fn into_db_error(self) -> DbError {
        match self {
            OpenFailure::Corrupt => {
                DbError::Io("o banco continua ilegível depois da recuperação".into())
            }
            OpenFailure::Other(e) => e,
        }
    }
}

fn is_corruption(e: &rusqlite::Error) -> bool {
    matches!(
        e.sqlite_error_code(),
        Some(ErrorCode::NotADatabase | ErrorCode::DatabaseCorrupt)
    )
}

fn open_checked(path: &Path) -> Result<Connection, OpenFailure> {
    let flags = OpenFlags::SQLITE_OPEN_READ_WRITE
        | OpenFlags::SQLITE_OPEN_CREATE
        | OpenFlags::SQLITE_OPEN_NO_MUTEX;
    let conn = Connection::open_with_flags(path, flags).map_err(|e| {
        if is_corruption(&e) {
            OpenFailure::Corrupt
        } else {
            OpenFailure::Other(e.into())
        }
    })?;

    let setup = || -> rusqlite::Result<String> {
        conn.busy_timeout(std::time::Duration::from_millis(2000))?;
        conn.pragma_update(None, "locking_mode", "EXCLUSIVE")?;
        let mode: String =
            conn.pragma_update_and_check(None, "journal_mode", "WAL", |r| r.get(0))?;
        if !mode.eq_ignore_ascii_case("wal") {
            return Err(rusqlite::Error::InvalidQuery);
        }
        conn.pragma_update(None, "synchronous", "FULL")?;
        conn.pragma_update(None, "foreign_keys", "ON")?;
        // Takes the exclusive lock now (not at the first save) and checks the file.
        conn.query_row("PRAGMA quick_check", [], |r| r.get::<_, String>(0))
    };
    match setup() {
        Ok(check) if check == "ok" => Ok(conn),
        Ok(_) => Err(OpenFailure::Corrupt),
        Err(e) if is_corruption(&e) => Err(OpenFailure::Corrupt),
        Err(e) => Err(OpenFailure::Other(e.into())),
    }
}

/// Renames the db and its WAL/SHM companions to `nexnotes.corrompido-<ms>.db*`.
/// The WAL may hold committed data, so it travels with the main file.
fn quarantine(path: &Path) -> Result<PathBuf, DbError> {
    let stamp = now_ms();
    let target = path.with_file_name(format!("nexnotes.corrompido-{stamp}.db"));
    std::fs::rename(path, &target).map_err(|e| DbError::Io(e.to_string()))?;
    for suffix in ["-wal", "-shm"] {
        let side = PathBuf::from(format!("{}{suffix}", path.display()));
        if side.exists() {
            let side_target = PathBuf::from(format!("{}{suffix}", target.display()));
            std::fs::rename(&side, side_target).map_err(|e| DbError::Io(e.to_string()))?;
        }
    }
    Ok(target)
}

#[cfg(test)]
pub(crate) mod test_util {
    use super::*;

    pub fn fresh() -> (tempfile::TempDir, Db) {
        let dir = tempfile::tempdir().expect("tempdir");
        let db = Db::open(dir.path()).expect("open");
        (dir, db)
    }
}

#[cfg(test)]
mod tests {
    use super::test_util::fresh;
    use super::*;

    #[test]
    fn creates_schema_from_scratch_with_safe_pragmas() {
        let (_dir, db) = fresh();
        let c = db.conn();
        assert_eq!(migrations::current_version(&c).unwrap(), migrations::LATEST);
        let mode: String = c
            .query_row("PRAGMA journal_mode", [], |r| r.get(0))
            .unwrap();
        assert_eq!(mode.to_lowercase(), "wal");
        let sync: i64 = c.query_row("PRAGMA synchronous", [], |r| r.get(0)).unwrap();
        assert_eq!(sync, 2, "synchronous must be FULL");
        assert_eq!(db.report, OpenReport::default());
    }

    #[test]
    fn reopening_is_idempotent_and_keeps_data() {
        let dir = tempfile::tempdir().unwrap();
        let id = {
            let db = Db::open(dir.path()).unwrap();
            notes::create(&db, "Persistente\ntexto").unwrap().id
        };
        let db = Db::open(dir.path()).unwrap();
        assert_eq!(notes::open(&db, &id).unwrap().body, "Persistente\ntexto");
        assert!(
            db.report.pre_migration_backup.is_none(),
            "no migration, no copy"
        );
    }

    #[test]
    fn second_process_cannot_open_the_same_file() {
        let dir = tempfile::tempdir().unwrap();
        let _first = Db::open(dir.path()).unwrap();
        let second = Db::open(dir.path());
        assert!(
            matches!(second, Err(DbError::InUse)),
            "got {:?}",
            second.err()
        );
        // And the first file is untouched (no quarantine happened).
        assert!(!std::fs::read_dir(dir.path()).unwrap().any(|e| {
            e.unwrap()
                .file_name()
                .to_string_lossy()
                .contains("corrompido")
        }));
    }

    #[test]
    fn garbage_file_is_quarantined_not_deleted() {
        let dir = tempfile::tempdir().unwrap();
        let garbage = b"isto nao e um banco sqlite, mas pode ser importante".repeat(100);
        std::fs::write(dir.path().join(DB_FILE), &garbage).unwrap();

        let db = Db::open(dir.path()).unwrap();
        let moved = db.report.quarantined.clone().expect("quarantined");
        assert_eq!(
            std::fs::read(&moved).unwrap(),
            garbage,
            "original bytes preserved"
        );
        // The new database works.
        notes::create(&db, "nova").unwrap();
    }

    #[test]
    fn corrupted_page_is_quarantined() {
        let dir = tempfile::tempdir().unwrap();
        {
            let db = Db::open(dir.path()).unwrap();
            for i in 0..200 {
                notes::create(&db, &format!("nota {i}\n{}", "x".repeat(2000))).unwrap();
            }
            // Checkpoint so the pages live in the main file.
            db.conn()
                .query_row("PRAGMA wal_checkpoint(TRUNCATE)", [], |_| Ok(()))
                .unwrap();
        }
        let path = dir.path().join(DB_FILE);
        let mut bytes = std::fs::read(&path).unwrap();
        // Smash a page in the middle of the file (header stays valid).
        let mid = bytes.len() / 2;
        for b in &mut bytes[mid..mid + 4096] {
            *b = 0xA5;
        }
        std::fs::write(&path, &bytes).unwrap();

        let db = Db::open(dir.path()).unwrap();
        let moved = db.report.quarantined.clone().expect("corruption detected");
        assert_eq!(std::fs::read(moved).unwrap(), bytes);
    }

    #[test]
    fn newer_schema_is_refused_and_left_alone() {
        let dir = tempfile::tempdir().unwrap();
        {
            let db = Db::open(dir.path()).unwrap();
            db.conn()
                .pragma_update(None, "user_version", migrations::LATEST + 5)
                .unwrap();
        }
        let before = std::fs::read(dir.path().join(DB_FILE)).unwrap();
        let r = Db::open(dir.path());
        assert!(matches!(r, Err(DbError::NewerSchema { .. })));
        assert_eq!(std::fs::read(dir.path().join(DB_FILE)).unwrap(), before);
    }

    #[test]
    fn backup_copy_is_a_readable_database() {
        let dir = tempfile::tempdir().unwrap();
        let db = Db::open(dir.path()).unwrap();
        notes::create(&db, "copiar").unwrap();
        let file = dir.path().join("copia.db");
        db.conn()
            .execute("VACUUM INTO ?1", [file.to_string_lossy().as_ref()])
            .unwrap();
        let c = Connection::open(&file).unwrap();
        let n: i64 = c
            .query_row(
                "SELECT count(*) FROM notes_fts WHERE notes_fts MATCH 'copiar'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(n, 1, "FTS index still matches in the copy (stable rowid)");
    }
}
