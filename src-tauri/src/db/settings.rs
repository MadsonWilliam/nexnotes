//! User settings, stored next to the notes (D-041) so backups carry them.
//! Keys are namespaced (`setting.<name>`) inside `app_state`; values are JSON text
//! the screen validates on read (never trusted blindly on either side).

use rusqlite::{OptionalExtension, params};

use super::{Db, DbError};

const PREFIX: &str = "setting.";
pub const MAX_VALUE_BYTES: usize = 16 * 1024;

fn key_of(name: &str) -> Result<String, DbError> {
    let ok = !name.is_empty()
        && name.len() <= 64
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '.' || c == '-');
    if !ok {
        return Err(DbError::NotFound);
    }
    Ok(format!("{PREFIX}{name}"))
}

pub fn get(db: &Db, name: &str) -> Result<Option<String>, DbError> {
    let key = key_of(name)?;
    Ok(db
        .conn()
        .query_row("SELECT value FROM app_state WHERE key = ?1", [key], |r| {
            r.get(0)
        })
        .optional()?)
}

pub fn set(db: &Db, name: &str, value: &str) -> Result<(), DbError> {
    let key = key_of(name)?;
    if value.len() > MAX_VALUE_BYTES {
        return Err(DbError::TooLarge {
            bytes: value.len(),
            max: MAX_VALUE_BYTES,
        });
    }
    db.conn().execute(
        "INSERT INTO app_state (key, value) VALUES (?1, ?2)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![key, value],
    )?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::test_util::fresh;

    #[test]
    fn round_trip_and_overwrite() {
        let (_d, db) = fresh();
        assert_eq!(get(&db, "appearance").unwrap(), None);
        set(&db, "appearance", r#"{"direction":"iris"}"#).unwrap();
        set(&db, "appearance", r#"{"direction":"ember"}"#).unwrap();
        assert_eq!(
            get(&db, "appearance").unwrap().as_deref(),
            Some(r#"{"direction":"ember"}"#)
        );
    }

    #[test]
    fn settings_cannot_reach_other_app_state_keys() {
        let (_d, db) = fresh();
        let n = crate::db::notes::create(&db, "nota").unwrap();
        // The last-note pointer lives in app_state too: a setting must never touch it.
        for bad in ["", "../last_note_id", "last note", "a/b", &"x".repeat(65)] {
            assert!(
                matches!(set(&db, bad, "x"), Err(DbError::NotFound)),
                "{bad:?}"
            );
        }
        set(&db, "last_note_id", "falso").unwrap(); // stored as setting.last_note_id
        assert_eq!(crate::db::notes::last(&db).unwrap().unwrap().id, n.id);
    }

    #[test]
    fn oversized_value_is_refused() {
        let (_d, db) = fresh();
        let big = "x".repeat(MAX_VALUE_BYTES + 1);
        assert!(matches!(
            set(&db, "appearance", &big),
            Err(DbError::TooLarge { .. })
        ));
    }
}
