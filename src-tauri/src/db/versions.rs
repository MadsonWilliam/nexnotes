//! Earlier versions of notes: safety copies (M1) and history (M2).

use rusqlite::{OptionalExtension, Transaction, params};
use serde::Serialize;

use super::{Db, DbError, notes, now_ms};

pub const REASON_PRE_EDITOR: &str = "pre-editor";
pub const REASON_AUTO: &str = "auto";
pub const REASON_BEFORE_RESTORE: &str = "antes-de-restaurar";

const MINUTE_MS: i64 = 60 * 1000;
const DAY_MS: i64 = 24 * 60 * MINUTE_MS;
/// At most one automatic version per 10 minutes of editing (BLUEPRINT §4).
pub const AUTO_INTERVAL_MS: i64 = 10 * MINUTE_MS;
pub const KEEP_AUTO_MS: i64 = 30 * DAY_MS;
pub const KEEP_PRE_EDITOR_MS: i64 = 90 * DAY_MS;
pub const KEEP_TRASH_MS: i64 = 30 * DAY_MS;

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

/// Inside a save: keeps the text being replaced as an automatic version when the
/// newest version of this note is older than AUTO_INTERVAL_MS (or there is none).
pub(crate) fn auto_version(
    tx: &Transaction<'_>,
    id: &str,
    replaced: &str,
    now: i64,
) -> rusqlite::Result<()> {
    if notes::is_blank(replaced) {
        return Ok(());
    }
    let newest: Option<(i64, String)> = tx
        .query_row(
            "SELECT created_at, body FROM note_versions WHERE note_id = ?1 ORDER BY created_at DESC, id DESC LIMIT 1",
            [id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;
    let due = match &newest {
        None => true,
        // A version dated in the future (clock moved back) does not block new ones (review L6).
        Some((at, body)) => (now - at >= AUTO_INTERVAL_MS || *at > now) && body != replaced,
    };
    if due {
        tx.execute(
            "INSERT INTO note_versions (note_id, body, reason, created_at) VALUES (?1, ?2, ?3, ?4)",
            params![id, replaced, REASON_AUTO, now],
        )?;
    }
    Ok(())
}

/// Puts a version back as the note's text. The current text becomes a version
/// first, so restoring never loses anything (M2 criterion 4).
pub fn restore(
    db: &Db,
    note_id: &str,
    version_id: i64,
    expected_rev: i64,
) -> Result<notes::Saved, DbError> {
    let body: Option<String> = db
        .conn()
        .query_row(
            "SELECT body FROM note_versions WHERE id = ?1 AND note_id = ?2",
            params![version_id, note_id],
            |r| r.get(0),
        )
        .optional()?;
    let Some(body) = body else {
        return Err(DbError::NotFound);
    };
    notes::save_with(
        db,
        note_id,
        &body,
        expected_rev,
        now_ms(),
        Some(REASON_BEFORE_RESTORE),
    )
}

/// Retention, run at startup: automatic versions after 30 days, pre-editor copies
/// after 90 days, notes in the Trash after 30 days (with their versions and tags).
/// Returns (versions removed, notes removed).
pub fn purge(db: &Db, now: i64) -> Result<(usize, usize), DbError> {
    let mut conn = db.conn();
    let tx = conn.transaction()?;
    // Clock behind the data (wrong date, BIOS reset): deleting by age would be a guess,
    // so nothing is purged until the clock is past the newest write (review L6).
    let newest: i64 = tx.query_row(
        "SELECT MAX(t) FROM (SELECT MAX(updated_at) AS t FROM notes UNION ALL SELECT MAX(created_at) FROM note_versions)",
        [],
        |r| r.get::<_, Option<i64>>(0),
    )?
    .unwrap_or(0);
    if now < newest {
        return Ok((0, 0));
    }
    let mut versions = tx.execute(
        "DELETE FROM note_versions WHERE reason = ?1 AND created_at < ?2",
        params![REASON_PRE_EDITOR, now - KEEP_PRE_EDITOR_MS],
    )?;
    versions += tx.execute(
        "DELETE FROM note_versions WHERE reason <> ?1 AND created_at < ?2",
        params![REASON_PRE_EDITOR, now - KEEP_AUTO_MS],
    )?;
    let notes = tx.execute(
        "DELETE FROM notes WHERE deleted_at IS NOT NULL AND deleted_at < ?1",
        params![now - KEEP_TRASH_MS],
    )?;
    tx.commit()?;
    Ok((versions, notes))
}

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

    const T0: i64 = 1_800_000_000_000;

    fn bodies(db: &Db, id: &str) -> Vec<(String, String)> {
        list(db, id)
            .unwrap()
            .into_iter()
            .map(|v| (v.body, v.reason))
            .collect()
    }

    #[test]
    fn history_keeps_one_version_per_ten_minutes_of_editing() {
        let (_d, db) = fresh();
        let n = notes::create(&db, "v1").unwrap();
        // First edit: the text before it becomes a version.
        notes::save_with(&db, &n.id, "v2", 1, T0, None).unwrap();
        // Edits within 10 minutes: no new versions.
        notes::save_with(&db, &n.id, "v3", 2, T0 + 60_000, None).unwrap();
        notes::save_with(&db, &n.id, "v4", 3, T0 + 9 * 60_000, None).unwrap();
        assert_eq!(
            bodies(&db, &n.id),
            [("v1".to_string(), REASON_AUTO.to_string())]
        );
        // 10 minutes after the last version: the text being replaced (v4) is kept.
        notes::save_with(&db, &n.id, "v5", 4, T0 + AUTO_INTERVAL_MS, None).unwrap();
        assert_eq!(list(&db, &n.id).unwrap()[0].body, "v4");
        assert_eq!(list(&db, &n.id).unwrap().len(), 2);
    }

    #[test]
    fn restoring_a_version_keeps_the_current_text_first() {
        let (_d, db) = fresh();
        let n = notes::create(&db, "original").unwrap();
        notes::save_with(&db, &n.id, "atual", 1, T0, None).unwrap();
        let v = list(&db, &n.id).unwrap()[0].clone();
        assert_eq!(v.body, "original");
        let s = restore(&db, &n.id, v.id, 2).unwrap();
        assert_eq!(s.rev, 3);
        assert_eq!(notes::open(&db, &n.id).unwrap().body, "original");
        let all = bodies(&db, &n.id);
        assert!(
            all.contains(&("atual".to_string(), REASON_BEFORE_RESTORE.to_string())),
            "{all:?}"
        );
        // Stale rev or someone else's version: refused, nothing changes.
        assert!(matches!(
            restore(&db, &n.id, v.id, 2),
            Err(DbError::Conflict { .. })
        ));
        let other = notes::create(&db, "outra").unwrap();
        assert!(matches!(
            restore(&db, &other.id, v.id, 1),
            Err(DbError::NotFound)
        ));
    }

    #[test]
    fn retention_purges_old_versions_and_old_trash_only() {
        let (_d, db) = fresh();
        let keep = notes::create(&db, "fica").unwrap();
        let gone = notes::create(&db, "vai").unwrap();
        let recent_trash = notes::create(&db, "recente").unwrap();
        {
            let c = db.conn();
            c.execute(
                "INSERT INTO note_versions (note_id, body, reason, created_at) VALUES (?1, 'auto velha', ?2, ?3), (?1, 'auto nova', ?2, ?4), (?1, 'pre velha', ?5, ?6), (?1, 'pre 60 dias', ?5, ?7)",
                params![keep.id, REASON_AUTO, T0 - KEEP_AUTO_MS - 1, T0 - 1000, REASON_PRE_EDITOR, T0 - KEEP_PRE_EDITOR_MS - 1, T0 - 60 * DAY_MS],
            )
            .unwrap();
            c.execute(
                "UPDATE notes SET deleted_at = ?2 WHERE id = ?1",
                params![gone.id, T0 - KEEP_TRASH_MS - 1],
            )
            .unwrap();
            c.execute(
                "UPDATE notes SET deleted_at = ?2 WHERE id = ?1",
                params![recent_trash.id, T0 - DAY_MS],
            )
            .unwrap();
        }
        // Real "now" is unrelated to T0: pin the notes' dates under it.
        db.conn()
            .execute("UPDATE notes SET updated_at = ?1", [T0 - DAY_MS])
            .unwrap();
        assert_eq!(purge(&db, T0).unwrap(), (2, 1));
        let left: Vec<String> = list(&db, &keep.id)
            .unwrap()
            .into_iter()
            .map(|v| v.body)
            .collect();
        assert_eq!(left, ["auto nova", "pre 60 dias"]);
        assert!(matches!(notes::open(&db, &gone.id), Err(DbError::NotFound)));
        assert_eq!(
            notes::trash_list(&db, 50, 0).unwrap().len(),
            1,
            "recent trash stays"
        );
        // Live notes are never touched by retention.
        assert_eq!(notes::open(&db, &keep.id).unwrap().body, "fica");
    }

    #[test]
    fn a_clock_behind_the_data_purges_nothing() {
        let (_d, db) = fresh();
        let n = notes::create(&db, "x").unwrap();
        db.conn()
            .execute(
                "UPDATE notes SET updated_at = ?2, deleted_at = ?2 WHERE id = ?1",
                params![n.id, T0],
            )
            .unwrap();
        // Clock reset to a year before the last write: nothing is old, nothing goes.
        assert_eq!(purge(&db, T0 - 365 * DAY_MS).unwrap(), (0, 0));
        assert_eq!(notes::trash_list(&db, 50, 0).unwrap().len(), 1);
    }

    #[test]
    fn a_future_dated_version_does_not_block_history() {
        let (_d, db) = fresh();
        let n = notes::create(&db, "v1").unwrap();
        notes::save_with(&db, &n.id, "v2", 1, T0 + 365 * DAY_MS, None).unwrap();
        // The clock went back a year: the next edit still keeps a version.
        notes::save_with(&db, &n.id, "v3", 2, T0, None).unwrap();
        assert_eq!(list(&db, &n.id).unwrap().len(), 2);
    }

    #[test]
    fn delete_forever_only_from_the_trash_and_takes_versions_along() {
        let (_d, db) = fresh();
        let n = notes::create(&db, "x").unwrap();
        notes::save(&db, &n.id, "y", 1).unwrap();
        assert!(
            matches!(notes::delete_forever(&db, &n.id), Err(DbError::NotFound)),
            "live note is never erased"
        );
        notes::trash(&db, &n.id).unwrap();
        notes::delete_forever(&db, &n.id).unwrap();
        let left: i64 = db
            .conn()
            .query_row(
                "SELECT count(*) FROM note_versions WHERE note_id = ?1",
                [&n.id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(left, 0);
    }

    #[test]
    fn pin_duplicate_and_tags_follow_saves() {
        let (_d, db) = fresh();
        let n = notes::create(&db, "Nota #cliente").unwrap();
        notes::set_pinned(&db, &n.id, true).unwrap();
        assert!(notes::list(&db, 10, 0).unwrap()[0].pinned);
        notes::save(&db, &n.id, "Nota #fornecedor", 1).unwrap();
        let tags: Vec<String> = crate::db::tags::all(&db)
            .unwrap()
            .into_iter()
            .map(|t| t.0)
            .collect();
        assert_eq!(tags, ["fornecedor"]);
        let d = notes::duplicate(&db, &n.id).unwrap();
        assert_eq!(d.body, "Nota #fornecedor");
        assert_eq!(
            crate::db::tags::all(&db).unwrap(),
            [("fornecedor".to_string(), 2)]
        );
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
                .execute_batch("DROP TABLE note_versions; DROP TABLE note_tags; DROP INDEX notes_trash; DELETE FROM app_state WHERE key = 'tags_backfilled_v3'; PRAGMA user_version = 1;")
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
