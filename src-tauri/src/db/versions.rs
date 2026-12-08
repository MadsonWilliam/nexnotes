//! Earlier versions of notes (M1: safety copy before the editor rewrites a note).

use rusqlite::{OptionalExtension, params};
use serde::Serialize;

use super::{Db, DbError, now_ms};

pub const REASON_PRE_EDITOR: &str = "pre-editor";

#[allow(dead_code)] // M2: history screen
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Version {
    pub id: i64,
    pub body: String,
    pub reason: String,
    pub created_at: i64,
}

/// Keeps `body` as a version of note `id`, unless the newest version already
/// holds exactly that text (idempotent: retries never pile up copies).
/// Returns true when a new version was written.
pub fn snapshot(db: &Db, id: &str, body: &str, reason: &str) -> Result<bool, DbError> {
    // Same limit as a note (review L7).
    if body.len() > super::notes::MAX_BODY_BYTES {
        return Err(DbError::TooLarge {
            bytes: body.len(),
            max: super::notes::MAX_BODY_BYTES,
        });
    }
    let mut conn = db.conn();
    let tx = conn.transaction()?;
    let exists: Option<i64> = tx
        .query_row("SELECT 1 FROM notes WHERE id = ?1", [id], |r| r.get(0))
        .optional()?;
    if exists.is_none() {
        return Err(DbError::NotFound);
    }
    let newest: Option<String> = tx
        .query_row(
            "SELECT body FROM note_versions WHERE note_id = ?1 ORDER BY created_at DESC, id DESC LIMIT 1",
            [id],
            |r| r.get(0),
        )
        .optional()?;
    if newest.as_deref() == Some(body) {
        return Ok(false);
    }
    tx.execute(
        "INSERT INTO note_versions (note_id, body, reason, created_at) VALUES (?1, ?2, ?3, ?4)",
        params![id, body, reason, now_ms()],
    )?;
    tx.commit()?;
    Ok(true)
}

#[allow(dead_code)] // M2: history screen
pub fn list(db: &Db, id: &str) -> Result<Vec<Version>, DbError> {
    let conn = db.conn();
    let mut stmt = conn.prepare_cached(
        "SELECT id, body, reason, created_at FROM note_versions WHERE note_id = ?1 ORDER BY created_at DESC, id DESC",
    )?;
    let rows = stmt.query_map([id], |r| {
        Ok(Version {
            id: r.get(0)?,
            body: r.get(1)?,
            reason: r.get(2)?,
            created_at: r.get(3)?,
        })
    })?;
    Ok(rows.collect::<Result<_, _>>()?)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::{notes, test_util::fresh};

    #[test]
    fn keeps_the_original_and_is_idempotent() {
        let (_d, db) = fresh();
        let n = notes::create(&db, "5*3 e a_b_c").unwrap();
        assert!(snapshot(&db, &n.id, "5*3 e a_b_c", REASON_PRE_EDITOR).unwrap());
        assert!(
            !snapshot(&db, &n.id, "5*3 e a_b_c", REASON_PRE_EDITOR).unwrap(),
            "retry adds nothing"
        );
        notes::save(&db, &n.id, "5\\*3 e a\\_b\\_c", 1).unwrap();
        let v = list(&db, &n.id).unwrap();
        assert_eq!(v.len(), 1);
        assert_eq!(v[0].body, "5*3 e a_b_c");
        assert_eq!(v[0].reason, REASON_PRE_EDITOR);
    }

    #[test]
    fn unknown_note_is_refused() {
        let (_d, db) = fresh();
        assert!(matches!(
            snapshot(&db, "nao-existe", "x", REASON_PRE_EDITOR),
            Err(DbError::NotFound)
        ));
    }

    #[test]
    fn migration_from_v1_keeps_notes_and_adds_versions() {
        let dir = tempfile::tempdir().unwrap();
        {
            let db = crate::db::Db::open(dir.path()).unwrap();
            notes::create(&db, "nota da v1").unwrap();
            // Pretend this database was written by 0.3.0 (schema v1).
            db.conn()
                .execute_batch("DROP TABLE note_versions; PRAGMA user_version = 1;")
                .unwrap();
        }
        let db = crate::db::Db::open(dir.path()).unwrap();
        assert!(
            db.report.pre_migration_backup.is_some(),
            "copy made before v1 -> v2"
        );
        let n = notes::last(&db).unwrap().unwrap();
        assert_eq!(n.body, "nota da v1");
        assert!(snapshot(&db, &n.id, "x", REASON_PRE_EDITOR).unwrap());
    }
}
