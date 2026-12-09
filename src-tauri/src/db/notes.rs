//! Note operations. Every write is one transaction; `rev` prevents an older
//! save from overwriting a newer one.

use rusqlite::{OptionalExtension, Row, params};
use serde::Serialize;

use super::{Db, DbError, now_ms, tags, versions};

/// Hard limit per note (bytes of UTF-8). A notes app is not a file store.
pub const MAX_BODY_BYTES: usize = 10 * 1024 * 1024;
const TITLE_MAX_CHARS: usize = 120;
pub const UNTITLED: &str = "Sem título";
const LAST_NOTE_KEY: &str = "last_note_id";

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Note {
    pub id: String,
    pub title: String,
    pub body: String,
    pub pinned: bool,
    pub rev: i64,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct NoteSummary {
    pub id: String,
    pub title: String,
    pub pinned: bool,
    pub char_count: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Saved {
    pub rev: i64,
    pub title: String,
    pub updated_at: i64,
}

/// Title = first non-blank line, without Markdown heading/list markers, trimmed and cut.
/// Kept in sync with `src/lib/title.ts`.
pub fn derive_title(body: &str) -> String {
    let line = body
        .lines()
        .map(trim_ws)
        .find(|l| !l.is_empty())
        .unwrap_or("");
    let line = line.trim_start_matches('#').trim_start_matches(is_ws);
    let line = line
        .strip_prefix("- [ ] ")
        .or_else(|| line.strip_prefix("- [x] "))
        .or_else(|| line.strip_prefix("- "))
        .or_else(|| line.strip_prefix("> "))
        .unwrap_or(line);
    let cleaned = clean_inline(trim_ws(line));
    let line = trim_ws(&cleaned);
    if line.is_empty() {
        return UNTITLED.to_string();
    }
    let mut out: String = line.chars().take(TITLE_MAX_CHARS).collect();
    if line.chars().count() > TITLE_MAX_CHARS {
        out.push('…');
    }
    out
}

/// Markdown inline syntax out of a title line (M1 review, L8): escapes undone,
/// `**` `~~` `==` and backticks dropped, a few entities decoded, and a spoiler
/// shown as "•••" so a secret never appears in the title or the note list.
/// Same algorithm as `cleanInline` in src/lib/title.ts.
pub fn clean_inline(line: &str) -> String {
    const ENTITIES: [(&str, &str); 6] = [
        ("&#32;", " "),
        ("&#9;", " "),
        ("&lt;", "<"),
        ("&gt;", ">"),
        ("&quot;", "\""),
        ("&amp;", "&"),
    ];
    let chars: Vec<char> = line.chars().collect();
    let mut out = String::with_capacity(line.len());
    let mut i = 0;
    let at = |i: usize, s: &str| -> bool {
        let n = s.chars().count();
        i + n <= chars.len() && chars[i..i + n].iter().copied().eq(s.chars())
    };
    while i < chars.len() {
        let c = chars[i];
        if c == '\\' && i + 1 < chars.len() && chars[i + 1].is_ascii_punctuation() {
            out.push(chars[i + 1]);
            i += 2;
        } else if at(i, "||") {
            // Find the closing "||" (skipping escaped characters).
            let mut j = i + 2;
            let mut close = None;
            while j + 1 < chars.len() {
                if chars[j] == '\\' {
                    j += 2;
                    continue;
                }
                if chars[j] == '|' && chars[j + 1] == '|' && j > i + 2 {
                    close = Some(j);
                    break;
                }
                j += 1;
            }
            match close {
                Some(j) => {
                    out.push_str("•••");
                    i = j + 2;
                }
                None => {
                    out.push_str("||");
                    i += 2;
                }
            }
        } else if at(i, "**") || at(i, "~~") || at(i, "==") {
            i += 2;
        } else if c == '`' {
            i += 1;
        } else if c == '&' {
            match ENTITIES.iter().find(|(e, _)| at(i, e)) {
                Some((e, v)) => {
                    out.push_str(v);
                    i += e.chars().count();
                }
                None => {
                    out.push(c);
                    i += 1;
                }
            }
        } else {
            out.push(c);
            i += 1;
        }
    }
    out
}

/// "Blank" for NexNotes: Unicode White_Space plus U+FEFF (BOM from pasted files).
/// Same set as `isWs` in src/lib/title.ts (JS `\s` plus U+0085).
pub fn is_ws(c: char) -> bool {
    c.is_whitespace() || c == '\u{FEFF}'
}

fn trim_ws(s: &str) -> &str {
    s.trim_matches(is_ws)
}

pub fn is_blank(body: &str) -> bool {
    body.chars().all(is_ws)
}

fn check_size(body: &str) -> Result<(), DbError> {
    if body.len() > MAX_BODY_BYTES {
        return Err(DbError::TooLarge {
            bytes: body.len(),
            max: MAX_BODY_BYTES,
        });
    }
    Ok(())
}

fn char_count(body: &str) -> i64 {
    body.chars().count() as i64
}

const NOTE_COLS: &str = "id, title, body, pinned, rev, created_at, updated_at, deleted_at";

fn note_from_row(r: &Row<'_>) -> rusqlite::Result<(Note, Option<i64>)> {
    Ok((
        Note {
            id: r.get(0)?,
            title: r.get(1)?,
            body: r.get(2)?,
            pinned: r.get::<_, i64>(3)? == 1,
            rev: r.get(4)?,
            created_at: r.get(5)?,
            updated_at: r.get(6)?,
        },
        r.get(7)?,
    ))
}

fn set_last(tx: &rusqlite::Transaction<'_>, id: &str) -> rusqlite::Result<()> {
    tx.execute(
        "INSERT INTO app_state (key, value) VALUES (?1, ?2)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![LAST_NOTE_KEY, id],
    )?;
    Ok(())
}

/// Creates a note. Blank text is refused: an empty draft never becomes a row.
pub fn create(db: &Db, body: &str) -> Result<Note, DbError> {
    create_with(db, body, true)
}

/// `make_last`: false for imports, so the open note stays the one the app reopens.
pub fn create_with(db: &Db, body: &str, make_last: bool) -> Result<Note, DbError> {
    if is_blank(body) {
        return Err(DbError::EmptyNote);
    }
    check_size(body)?;
    let now = now_ms();
    let title = derive_title(body);
    let mut conn = db.conn();
    let tx = conn.transaction()?;
    let id: String = tx.query_row(
        "INSERT INTO notes (id, title, body, char_count, created_at, updated_at, last_opened_at)
         VALUES (lower(hex(randomblob(16))), ?1, ?2, ?3, ?4, ?4, ?4)
         RETURNING id",
        params![title, body, char_count(body), now],
        |r| r.get(0),
    )?;
    tags::set(&tx, &id, body)?;
    if make_last {
        set_last(&tx, &id)?;
    }
    tx.commit()?;
    Ok(Note {
        id,
        title,
        body: body.to_string(),
        pinned: false,
        rev: 1,
        created_at: now,
        updated_at: now,
    })
}

/// Saves new text if `expected_rev` is still the stored one.
/// A note that becomes blank is kept (nothing is deleted on its own).
pub fn save(db: &Db, id: &str, body: &str, expected_rev: i64) -> Result<Saved, DbError> {
    save_with(db, id, body, expected_rev, now_ms(), None)
}

/// `keep_current`: also keep the text being replaced as a version with this reason
/// (restoring a version). Otherwise the automatic history rule applies (M2).
/// Tags are updated in the same transaction.
pub(crate) fn save_with(
    db: &Db,
    id: &str,
    body: &str,
    expected_rev: i64,
    now: i64,
    keep_current: Option<&str>,
) -> Result<Saved, DbError> {
    check_size(body)?;
    let title = derive_title(body);
    let mut conn = db.conn();
    let tx = conn.transaction()?;
    let row: Option<(i64, Option<i64>, String)> = tx
        .query_row(
            "SELECT rev, deleted_at, body FROM notes WHERE id = ?1",
            [id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()?;
    let Some((rev, deleted_at, stored)) = row else {
        return Err(DbError::NotFound);
    };
    if deleted_at.is_some() {
        return Err(DbError::InTrash);
    }
    if rev != expected_rev {
        return Err(DbError::Conflict { current_rev: rev });
    }
    if stored == body {
        // Nothing changed: no write, no new rev (blur/hide flushes are free).
        let (title, updated_at): (String, i64) = tx.query_row(
            "SELECT title, updated_at FROM notes WHERE id = ?1",
            [id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )?;
        return Ok(Saved {
            rev,
            title,
            updated_at,
        });
    }
    let new_rev = rev + 1;
    match keep_current {
        Some(reason) if !is_blank(&stored) => {
            tx.execute(
                "INSERT INTO note_versions (note_id, body, reason, created_at) VALUES (?1, ?2, ?3, ?4)",
                params![id, stored, reason, now],
            )?;
        }
        Some(_) => {}
        None => versions::auto_version(&tx, id, &stored, now)?,
    }
    tx.execute(
        "UPDATE notes SET body = ?2, title = ?3, char_count = ?4, rev = ?5, updated_at = ?6, last_opened_at = ?6,
                          is_blank = ?7
         WHERE id = ?1",
        params![id, body, title, char_count(body), new_rev, now, is_blank(body)],
    )?;
    tags::set(&tx, id, body)?;
    set_last(&tx, id)?;
    tx.commit()?;
    Ok(Saved {
        rev: new_rev,
        title,
        updated_at: now,
    })
}

/// Opens a live note and remembers it as the last one.
pub fn open(db: &Db, id: &str) -> Result<Note, DbError> {
    let mut conn = db.conn();
    let tx = conn.transaction()?;
    let found = tx
        .query_row(
            &format!("SELECT {NOTE_COLS} FROM notes WHERE id = ?1"),
            [id],
            note_from_row,
        )
        .optional()?;
    let Some((note, deleted_at)) = found else {
        return Err(DbError::NotFound);
    };
    if deleted_at.is_some() {
        return Err(DbError::InTrash);
    }
    tx.execute(
        "UPDATE notes SET last_opened_at = ?2 WHERE id = ?1",
        params![id, now_ms()],
    )?;
    set_last(&tx, id)?;
    tx.commit()?;
    Ok(note)
}

/// The note to show when the app opens: the last one opened, or else the most
/// recently edited live note, or none.
pub fn last(db: &Db) -> Result<Option<Note>, DbError> {
    let remembered: Option<String> = db
        .conn()
        .query_row(
            "SELECT value FROM app_state WHERE key = ?1",
            [LAST_NOTE_KEY],
            |r| r.get(0),
        )
        .optional()?;
    if let Some(id) = remembered {
        match open(db, &id) {
            Ok(n) => return Ok(Some(n)),
            Err(DbError::NotFound | DbError::InTrash) => {}
            Err(e) => return Err(e),
        }
    }
    let fallback: Option<String> = db
        .conn()
        .query_row(
            "SELECT id FROM notes WHERE deleted_at IS NULL ORDER BY updated_at DESC, seq DESC LIMIT 1",
            [],
            |r| r.get(0),
        )
        .optional()?;
    match fallback {
        Some(id) => open(db, &id).map(Some),
        None => Ok(None),
    }
}

/// Live, non-blank notes: pinned first, then most recently edited. Paginated.
pub fn list(db: &Db, limit: u32, offset: u32) -> Result<Vec<NoteSummary>, DbError> {
    let limit = limit.clamp(1, 500);
    let conn = db.conn();
    let mut stmt = conn.prepare_cached(
        "SELECT id, title, pinned, char_count, updated_at FROM notes
         WHERE deleted_at IS NULL AND is_blank = 0
         ORDER BY pinned DESC, updated_at DESC, seq DESC
         LIMIT ?1 OFFSET ?2",
    )?;
    let rows = stmt.query_map(params![limit, offset], |r| {
        Ok(NoteSummary {
            id: r.get(0)?,
            title: r.get(1)?,
            pinned: r.get::<_, i64>(2)? == 1,
            char_count: r.get(3)?,
            updated_at: r.get(4)?,
        })
    })?;
    Ok(rows.collect::<Result<_, _>>()?)
}

/// Moves a note to the Trash (soft delete). Nothing is ever erased here.
pub fn trash(db: &Db, id: &str) -> Result<(), DbError> {
    let n = db.conn().execute(
        "UPDATE notes SET deleted_at = ?2 WHERE id = ?1 AND deleted_at IS NULL",
        params![id, now_ms()],
    )?;
    if n == 0 {
        Err(DbError::NotFound)
    } else {
        Ok(())
    }
}

/// Pins or unpins a live note (does not count as an edit: updated_at unchanged).
pub fn set_pinned(db: &Db, id: &str, pinned: bool) -> Result<(), DbError> {
    let n = db.conn().execute(
        "UPDATE notes SET pinned = ?2 WHERE id = ?1 AND deleted_at IS NULL",
        params![id, pinned as i64],
    )?;
    if n == 0 {
        Err(DbError::NotFound)
    } else {
        Ok(())
    }
}

/// New note with the same text (and tags); becomes the last opened note.
pub fn duplicate(db: &Db, id: &str) -> Result<Note, DbError> {
    let body: Option<(String, Option<i64>)> = db
        .conn()
        .query_row(
            "SELECT body, deleted_at FROM notes WHERE id = ?1",
            [id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;
    match body {
        None => Err(DbError::NotFound),
        Some((_, Some(_))) => Err(DbError::InTrash),
        Some((body, None)) => create(db, &body),
    }
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TrashedNote {
    pub id: String,
    pub title: String,
    pub char_count: i64,
    pub deleted_at: i64,
}

/// Notes in the Trash, most recently deleted first.
pub fn trash_list(db: &Db, limit: u32, offset: u32) -> Result<Vec<TrashedNote>, DbError> {
    let conn = db.conn();
    let mut stmt = conn.prepare_cached(
        "SELECT id, title, char_count, deleted_at FROM notes WHERE deleted_at IS NOT NULL
         ORDER BY deleted_at DESC, seq DESC LIMIT ?1 OFFSET ?2",
    )?;
    let rows = stmt.query_map(params![limit.clamp(1, 500), offset], |r| {
        Ok(TrashedNote {
            id: r.get(0)?,
            title: r.get(1)?,
            char_count: r.get(2)?,
            deleted_at: r.get(3)?,
        })
    })?;
    Ok(rows.collect::<Result<_, _>>()?)
}

/// Erases a note for good, with its versions and tags. Only notes already in the
/// Trash: a live note can never be erased in one step.
pub fn delete_forever(db: &Db, id: &str) -> Result<(), DbError> {
    let n = db.conn().execute(
        "DELETE FROM notes WHERE id = ?1 AND deleted_at IS NOT NULL",
        [id],
    )?;
    if n == 0 {
        Err(DbError::NotFound)
    } else {
        Ok(())
    }
}

pub fn restore(db: &Db, id: &str) -> Result<(), DbError> {
    let n = db.conn().execute(
        "UPDATE notes SET deleted_at = NULL, updated_at = ?2 WHERE id = ?1 AND deleted_at IS NOT NULL",
        params![id, now_ms()],
    )?;
    if n == 0 {
        Err(DbError::NotFound)
    } else {
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::test_util::fresh;

    fn fts_hits(db: &Db, q: &str) -> i64 {
        db.conn()
            .query_row(
                "SELECT count(*) FROM notes_fts WHERE notes_fts MATCH ?1",
                [q],
                |r| r.get(0),
            )
            .unwrap()
    }

    #[test]
    fn title_rules() {
        assert_eq!(
            derive_title("primeira linha é titulo\n\nola"),
            "primeira linha é titulo"
        );
        assert_eq!(
            derive_title("\n\n   \n## Script pausa\ncorpo"),
            "Script pausa"
        );
        assert_eq!(derive_title("- [ ] comprar pão"), "comprar pão");
        assert_eq!(derive_title("   "), UNTITLED);
        assert_eq!(derive_title("###"), UNTITLED);
        // Same edge cases as src/lib/title.test.ts.
        assert_eq!(derive_title("\u{FEFF}# Título com BOM"), "Título com BOM");
        assert_eq!(derive_title("\u{FEFF}\nsegunda"), "segunda");
        assert_eq!(derive_title("\u{0085}\u{00A0}\nNEL"), "NEL");
        assert_eq!(derive_title("\r\n\r\nCRLF\r\nx"), "CRLF");
        assert_eq!(derive_title("> citação"), "citação");
        assert_eq!(derive_title("- [x] feito"), "feito");
        // M1: Markdown out of titles; spoilers never shown (same list in title.test.ts).
        assert_eq!(
            derive_title("Senha ||abc-123|| do painel"),
            "Senha ••• do painel"
        );
        assert_eq!(derive_title("preço 5\\*3 e a\\_b"), "preço 5*3 e a_b");
        assert_eq!(
            derive_title("**Pausa** do ==agente== `x` ~~y~~"),
            "Pausa do agente x y"
        );
        assert_eq!(
            derive_title("&#32;   recuado &lt;tag&gt; &amp;"),
            "recuado <tag> &"
        );
        assert_eq!(derive_title("\\|\\|não é spoiler"), "||não é spoiler");
        assert_eq!(derive_title("||só abre"), "||só abre");
        assert_eq!(derive_title("||segredo||"), "•••");
        let long = "a".repeat(300);
        assert_eq!(derive_title(&long).chars().count(), TITLE_MAX_CHARS + 1);
    }

    #[test]
    fn blank_note_is_never_created() {
        let (_d, db) = fresh();
        assert!(matches!(create(&db, ""), Err(DbError::EmptyNote)));
        assert!(matches!(create(&db, " \n\t\n "), Err(DbError::EmptyNote)));
        assert!(matches!(
            create(&db, "\u{FEFF}\u{0085}\u{3000}\r\n"),
            Err(DbError::EmptyNote)
        ));
        assert_eq!(list(&db, 50, 0).unwrap().len(), 0);
        assert!(last(&db).unwrap().is_none());
    }

    #[test]
    fn create_save_open_roundtrip_keeps_every_character() {
        let (_d, db) = fresh();
        // Emojis (outside the BMP), accents, CRLF, NUL-free control chars, RTL.
        let text = "Título ção 🚀👩🏽‍💻\r\nlinha 2\ttab\nمرحبا\n```powershell\n$x = \"a\"\n```";
        let n = create(&db, text).unwrap();
        assert_eq!(n.rev, 1);
        assert_eq!(n.title, "Título ção 🚀👩🏽‍💻");
        assert_eq!(open(&db, &n.id).unwrap().body, text);

        let edited = format!("{text}\nmais");
        let s = save(&db, &n.id, &edited, 1).unwrap();
        assert_eq!(s.rev, 2);
        assert_eq!(open(&db, &n.id).unwrap().body, edited);
    }

    #[test]
    fn stale_rev_is_refused_and_nothing_is_overwritten() {
        let (_d, db) = fresh();
        let n = create(&db, "v1").unwrap();
        save(&db, &n.id, "v2", 1).unwrap();
        let r = save(&db, &n.id, "atrasado", 1);
        assert!(matches!(r, Err(DbError::Conflict { current_rev: 2 })));
        assert_eq!(open(&db, &n.id).unwrap().body, "v2");
    }

    #[test]
    fn unchanged_save_does_not_bump_rev() {
        let (_d, db) = fresh();
        let n = create(&db, "igual").unwrap();
        assert_eq!(save(&db, &n.id, "igual", 1).unwrap().rev, 1);
        assert_eq!(save(&db, &n.id, "igual", 1).unwrap().rev, 1);
    }

    #[test]
    fn note_that_becomes_blank_is_kept_but_hidden_from_list() {
        let (_d, db) = fresh();
        let n = create(&db, "algo").unwrap();
        save(&db, &n.id, "", 1).unwrap();
        assert_eq!(open(&db, &n.id).unwrap().body, "");
        assert!(list(&db, 50, 0).unwrap().is_empty());
        save(&db, &n.id, "voltou", 2).unwrap();
        assert_eq!(list(&db, 50, 0).unwrap().len(), 1);
        // Only line breaks (SQLite's trim() would have called this "not blank").
        save(&db, &n.id, "\n\n\r\n\t", 3).unwrap();
        assert!(list(&db, 50, 0).unwrap().is_empty());
    }

    #[test]
    fn unknown_or_malformed_ids_are_not_found() {
        let (_d, db) = fresh();
        for id in ["", "nao-existe", "'; DROP TABLE notes; --", "%", "\u{0}"] {
            assert!(matches!(open(&db, id), Err(DbError::NotFound)), "{id:?}");
            assert!(
                matches!(save(&db, id, "x", 1), Err(DbError::NotFound)),
                "{id:?}"
            );
            assert!(matches!(trash(&db, id), Err(DbError::NotFound)), "{id:?}");
        }
        // The table survived the injection attempt.
        create(&db, "ainda aqui").unwrap();
    }

    #[test]
    fn trash_and_restore() {
        let (_d, db) = fresh();
        let n = create(&db, "lixeira").unwrap();
        trash(&db, &n.id).unwrap();
        assert!(matches!(open(&db, &n.id), Err(DbError::InTrash)));
        assert!(matches!(save(&db, &n.id, "x", 1), Err(DbError::InTrash)));
        assert!(list(&db, 50, 0).unwrap().is_empty());
        assert!(
            matches!(trash(&db, &n.id), Err(DbError::NotFound)),
            "already in trash"
        );
        restore(&db, &n.id).unwrap();
        assert_eq!(open(&db, &n.id).unwrap().body, "lixeira");
    }

    #[test]
    fn last_note_is_the_last_opened_or_edited() {
        let (_d, db) = fresh();
        let a = create(&db, "A").unwrap();
        let b = create(&db, "B").unwrap();
        assert_eq!(last(&db).unwrap().unwrap().id, b.id);
        open(&db, &a.id).unwrap();
        assert_eq!(last(&db).unwrap().unwrap().id, a.id);
        save(&db, &b.id, "B2", 1).unwrap();
        assert_eq!(last(&db).unwrap().unwrap().id, b.id);
        // Last one trashed: fall back to the most recently edited live note.
        trash(&db, &b.id).unwrap();
        assert_eq!(last(&db).unwrap().unwrap().id, a.id);
    }

    #[test]
    fn search_index_follows_every_write() {
        let (_d, db) = fresh();
        let n = create(&db, "Pausa do agente\nPowerShell Stop-Service").unwrap();
        assert_eq!(fts_hits(&db, "powershell"), 1);
        assert_eq!(fts_hits(&db, "pausa"), 1);
        save(&db, &n.id, "Outro assunto\nnada", 1).unwrap();
        assert_eq!(fts_hits(&db, "powershell"), 0);
        assert_eq!(fts_hits(&db, "assunto"), 1);
        // Accent-insensitive.
        create(&db, "Configuração").unwrap();
        assert_eq!(fts_hits(&db, "configuracao"), 1);
    }

    #[test]
    fn five_megabyte_note_round_trips() {
        let (_d, db) = fresh();
        let line = "Get-Process srmm-agent | Stop-Process -Force # çãé 🚀\n";
        let body = line.repeat(5 * 1024 * 1024 / line.len());
        let t = std::time::Instant::now();
        let n = create(&db, &body).unwrap();
        let edited = format!("{body}fim");
        save(&db, &n.id, &edited, 1).unwrap();
        assert_eq!(open(&db, &n.id).unwrap().body, edited);
        // Debug builds run unoptimized SQLite in parallel with other tests: generous cap.
        let cap = if cfg!(debug_assertions) { 30 } else { 5 };
        assert!(t.elapsed().as_secs() < cap, "5 MB took {:?}", t.elapsed());
    }

    #[test]
    fn oversized_note_is_refused_without_touching_the_stored_one() {
        let (_d, db) = fresh();
        let n = create(&db, "pequena").unwrap();
        let huge = "x".repeat(MAX_BODY_BYTES + 1);
        assert!(matches!(create(&db, &huge), Err(DbError::TooLarge { .. })));
        assert!(matches!(
            save(&db, &n.id, &huge, 1),
            Err(DbError::TooLarge { .. })
        ));
        assert_eq!(open(&db, &n.id).unwrap().body, "pequena");
    }

    #[test]
    fn ten_thousand_notes_list_fast_and_in_order() {
        let (_d, db) = fresh();
        {
            let mut c = db.conn();
            let tx = c.transaction().unwrap();
            for i in 0..10_000 {
                tx.execute(
                    "INSERT INTO notes (id, title, body, char_count, created_at, updated_at, last_opened_at, pinned)
                     VALUES (lower(hex(randomblob(16))), ?1, ?2, 10, ?3, ?3, ?3, ?4)",
                    params![format!("nota {i}"), format!("nota {i}\ncorpo"), i as i64, (i % 1000 == 0) as i64],
                )
                .unwrap();
            }
            tx.commit().unwrap();
        }
        let t = std::time::Instant::now();
        let page = list(&db, 50, 0).unwrap();
        let elapsed = t.elapsed();
        assert_eq!(page.len(), 50);
        assert!(page[..10].iter().all(|n| n.pinned), "pinned first");
        assert_eq!(page[10].title, "nota 9999", "then most recent");
        // Budget is 50 ms in release (measured separately); debug/CI gets slack.
        let cap = if cfg!(debug_assertions) { 500 } else { 50 };
        assert!(elapsed.as_millis() < cap, "list took {elapsed:?}");
        assert_eq!(
            list(&db, 50, 9_990).unwrap().len(),
            10,
            "pagination reaches the end"
        );
        assert_eq!(
            list(&db, 0, 0).unwrap().len(),
            1,
            "limit is clamped to at least 1"
        );
    }
}
