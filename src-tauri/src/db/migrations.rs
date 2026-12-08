//! Versioned schema migrations (PRAGMA user_version).
//!
//! Rules (PLAYBOOK §5): migrations only ADD (expand -> migrate -> contract),
//! each runs in one transaction, and an existing database is copied to
//! `backups/` before any migration touches it.

use std::path::Path;

use rusqlite::Connection;

use super::{DbError, now_ms};

/// Index = version - 1. Never edit a shipped migration: add a new one.
const MIGRATIONS: &[&str] = &[
    // v1 (E02): notes, full-text index, app state.
    r#"
    CREATE TABLE notes (
        -- Explicit INTEGER PRIMARY KEY = stable rowid. Without it VACUUM may
        -- renumber rowids and silently break the external-content FTS index.
        seq            INTEGER PRIMARY KEY,
        id             TEXT    NOT NULL UNIQUE,
        title          TEXT    NOT NULL,
        body           TEXT    NOT NULL,
        pinned         INTEGER NOT NULL DEFAULT 0 CHECK (pinned IN (0, 1)),
        rev            INTEGER NOT NULL DEFAULT 1,
        char_count     INTEGER NOT NULL DEFAULT 0,
        -- Computed in Rust (is_blank): SQLite's trim() only strips spaces.
        is_blank       INTEGER NOT NULL DEFAULT 0 CHECK (is_blank IN (0, 1)),
        created_at     INTEGER NOT NULL,
        updated_at     INTEGER NOT NULL,
        last_opened_at INTEGER NOT NULL,
        deleted_at     INTEGER
    ) STRICT;

    CREATE INDEX notes_live_recent ON notes (deleted_at, is_blank, pinned DESC, updated_at DESC);

    CREATE VIRTUAL TABLE notes_fts USING fts5(
        title, body,
        content = 'notes', content_rowid = 'seq',
        tokenize = 'unicode61 remove_diacritics 2'
    );

    CREATE TRIGGER notes_fts_ai AFTER INSERT ON notes BEGIN
        INSERT INTO notes_fts (rowid, title, body) VALUES (new.seq, new.title, new.body);
    END;
    CREATE TRIGGER notes_fts_ad AFTER DELETE ON notes BEGIN
        INSERT INTO notes_fts (notes_fts, rowid, title, body) VALUES ('delete', old.seq, old.title, old.body);
    END;
    CREATE TRIGGER notes_fts_au AFTER UPDATE OF title, body ON notes BEGIN
        INSERT INTO notes_fts (notes_fts, rowid, title, body) VALUES ('delete', old.seq, old.title, old.body);
        INSERT INTO notes_fts (rowid, title, body) VALUES (new.seq, new.title, new.body);
    END;

    CREATE TABLE app_state (
        key   TEXT PRIMARY KEY NOT NULL,
        value TEXT NOT NULL
    ) STRICT;
    "#,
    // v2 (M1): earlier versions of a note. First use: the original text of a note
    // whose Markdown does not survive the editor unchanged, kept before it is overwritten.
    // M2 builds the history screen on this table.
    r#"
    CREATE TABLE note_versions (
        id         INTEGER PRIMARY KEY,
        note_id    TEXT    NOT NULL REFERENCES notes (id) ON DELETE CASCADE,
        body       TEXT    NOT NULL,
        reason     TEXT    NOT NULL,
        created_at INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX note_versions_by_note ON note_versions (note_id, created_at DESC);
    "#,
    // v3 (M2): tags written as #palavra in the text, kept in step on every save.
    r#"
    CREATE TABLE note_tags (
        note_id TEXT NOT NULL REFERENCES notes (id) ON DELETE CASCADE,
        tag     TEXT NOT NULL,
        PRIMARY KEY (note_id, tag)
    ) STRICT, WITHOUT ROWID;
    CREATE INDEX note_tags_by_tag ON note_tags (tag);
    CREATE INDEX notes_trash ON notes (deleted_at) WHERE deleted_at IS NOT NULL;
    "#,
];

pub const LATEST: i64 = MIGRATIONS.len() as i64;

pub fn current_version(conn: &Connection) -> Result<i64, DbError> {
    Ok(conn.query_row("PRAGMA user_version", [], |r| r.get(0))?)
}

/// Brings the schema to LATEST. Returns the path of the pre-migration copy, if one was made.
pub fn migrate(
    conn: &mut Connection,
    data_dir: &Path,
) -> Result<Option<std::path::PathBuf>, DbError> {
    migrate_with(conn, data_dir, MIGRATIONS)
}

pub(crate) fn migrate_with(
    conn: &mut Connection,
    data_dir: &Path,
    migrations: &[&str],
) -> Result<Option<std::path::PathBuf>, DbError> {
    let latest = migrations.len() as i64;
    let current = current_version(conn)?;
    if current > latest {
        return Err(DbError::NewerSchema {
            found: current,
            supported: latest,
        });
    }
    if current == latest {
        return Ok(None);
    }

    // A database that already holds data (v>=1) is copied before it changes.
    let backup = if current >= 1 {
        let dir = data_dir.join("backups");
        std::fs::create_dir_all(&dir).map_err(|e| DbError::Io(e.to_string()))?;
        let file = dir.join(format!("pre-migracao-v{current}-{}.db", now_ms()));
        conn.execute("VACUUM INTO ?1", [file.to_string_lossy().as_ref()])?;
        Some(file)
    } else {
        None
    };

    for (i, sql) in migrations.iter().enumerate().skip(current as usize) {
        let version = i as i64 + 1;
        let tx = conn.transaction()?;
        tx.execute_batch(sql)?;
        // user_version lives in the db header and is written by this transaction.
        tx.pragma_update(None, "user_version", version)?;
        tx.commit()?;
    }
    Ok(backup)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::{Db, notes};

    #[test]
    fn existing_data_is_copied_before_a_new_migration() {
        let dir = tempfile::tempdir().unwrap();
        let db = Db::open(dir.path()).unwrap();
        notes::create(&db, "antes da v2").unwrap();
        let mut c = db.conn();

        // A future app that knows one migration more than this one.
        let mut next: Vec<&str> = MIGRATIONS.to_vec();
        next.push("CREATE TABLE extra (x TEXT) STRICT;");
        let copy = migrate_with(&mut c, dir.path(), &next)
            .unwrap()
            .expect("copy made");
        assert_eq!(current_version(&c).unwrap(), LATEST + 1);

        let old = Connection::open(&copy).unwrap();
        let v: i64 = old
            .query_row("PRAGMA user_version", [], |r| r.get(0))
            .unwrap();
        let body: String = old
            .query_row("SELECT body FROM notes", [], |r| r.get(0))
            .unwrap();
        assert_eq!((v, body.as_str()), (LATEST, "antes da v2"));
    }

    #[test]
    fn failing_migration_rolls_back_and_keeps_data() {
        let dir = tempfile::tempdir().unwrap();
        let db = Db::open(dir.path()).unwrap();
        notes::create(&db, "não pode sumir").unwrap();
        let mut c = db.conn();

        let mut broken: Vec<&str> = MIGRATIONS.to_vec();
        broken.push("CREATE TABLE ok_part (x TEXT); THIS IS NOT SQL;");
        assert!(migrate_with(&mut c, dir.path(), &broken).is_err());
        assert_eq!(current_version(&c).unwrap(), LATEST, "version unchanged");
        let partial: i64 = c
            .query_row(
                "SELECT count(*) FROM sqlite_master WHERE name = 'ok_part'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(partial, 0, "half-applied migration rolled back");
        let body: String = c
            .query_row("SELECT body FROM notes", [], |r| r.get(0))
            .unwrap();
        assert_eq!(body, "não pode sumir");
    }
}
