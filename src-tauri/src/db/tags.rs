//! Tags: `#palavra` written in the note (D-008: tags instead of folders).

use std::collections::BTreeSet;

use rusqlite::{OptionalExtension, Transaction, params};

use super::{Db, DbError};

const MAX_TAG_CHARS: usize = 64;
const BACKFILL_KEY: &str = "tags_backfilled_v3";

fn is_tag_char(c: char) -> bool {
    c.is_alphanumeric() || c == '_' || c == '-'
}

/// Tags in a Markdown body, lowercased. Not counted: code (fenced blocks and
/// `inline`), Markdown headings ("# Título") and escaped "\#".
pub fn extract(body: &str) -> BTreeSet<String> {
    let mut tags = BTreeSet::new();
    let mut fence: Option<String> = None;
    for raw_line in body.lines() {
        let line = raw_line.trim_start();
        // Fenced code: ``` or ~~~ (3+), closed by the same kind and length or more.
        let marker: String = line.chars().take_while(|&c| c == '`' || c == '~').collect();
        if marker.chars().count() >= 3
            && marker.chars().all(|c| c == marker.chars().next().unwrap())
        {
            match &fence {
                None => {
                    fence = Some(marker);
                    continue;
                }
                Some(open) if marker.starts_with(open.as_str()) && line.trim() == marker => {
                    fence = None;
                    continue;
                }
                _ => {}
            }
        }
        if fence.is_some() {
            continue;
        }
        let chars: Vec<char> = line.chars().collect();
        let mut i = 0;
        let mut in_code = false;
        while i < chars.len() {
            let c = chars[i];
            if c == '\\' {
                i += 2; // escaped character: never a tag
                continue;
            }
            if c == '`' {
                in_code = !in_code;
                i += 1;
                continue;
            }
            let starts_word = i == 0 || chars[i - 1].is_whitespace() || chars[i - 1] == '(';
            if !in_code && c == '#' && starts_word {
                // The editor writes "_" and "-" as "\_" / "\-": still part of the tag (review M2).
                let mut j = i + 1;
                let mut name = String::new();
                while j < chars.len() {
                    if is_tag_char(chars[j]) {
                        name.push(chars[j]);
                        j += 1;
                    } else if chars[j] == '\\' && matches!(chars.get(j + 1), Some('_') | Some('-'))
                    {
                        name.push(chars[j + 1]);
                        j += 2;
                    } else {
                        break;
                    }
                }
                // "#" followed by a space is a Markdown heading, "##x" is not a tag;
                // a tag needs at least one letter ("#1" is an issue number).
                if !name.is_empty()
                    && name.chars().any(char::is_alphabetic)
                    && name.chars().count() <= MAX_TAG_CHARS
                {
                    tags.insert(name.to_lowercase());
                }
                i = j.max(i + 1);
                continue;
            }
            i += 1;
        }
    }
    tags
}

/// Replaces the note's tags with the ones in `body` (inside the caller's transaction).
pub(crate) fn set(tx: &Transaction<'_>, note_id: &str, body: &str) -> rusqlite::Result<()> {
    tx.execute("DELETE FROM note_tags WHERE note_id = ?1", [note_id])?;
    let mut stmt = tx.prepare_cached("INSERT INTO note_tags (note_id, tag) VALUES (?1, ?2)")?;
    for tag in extract(body) {
        stmt.execute(params![note_id, tag])?;
    }
    Ok(())
}

/// One-time fill for notes written before v3 (idempotent, marked in app_state).
pub fn backfill(db: &Db) -> Result<(), DbError> {
    let mut conn = db.conn();
    let tx = conn.transaction()?;
    let done: Option<String> = tx
        .query_row(
            "SELECT value FROM app_state WHERE key = ?1",
            [BACKFILL_KEY],
            |r| r.get(0),
        )
        .optional()?;
    if done.is_some() {
        return Ok(());
    }
    let rows: Vec<(String, String)> = {
        let mut stmt = tx.prepare("SELECT id, body FROM notes")?;
        stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?
            .collect::<Result<_, _>>()?
    };
    for (id, body) in rows {
        set(&tx, &id, &body)?;
    }
    tx.execute(
        "INSERT INTO app_state (key, value) VALUES (?1, '1')",
        [BACKFILL_KEY],
    )?;
    tx.commit()?;
    Ok(())
}

/// Every tag in use by live notes, with how many notes have it.
pub fn all(db: &Db) -> Result<Vec<(String, i64)>, DbError> {
    let conn = db.conn();
    let mut stmt = conn.prepare_cached(
        "SELECT t.tag, count(*) FROM note_tags t JOIN notes n ON n.id = t.note_id
         WHERE n.deleted_at IS NULL GROUP BY t.tag ORDER BY count(*) DESC, t.tag",
    )?;
    let rows = stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?;
    Ok(rows.collect::<Result<_, _>>()?)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tags(s: &str) -> Vec<String> {
        extract(s).into_iter().collect()
    }

    #[test]
    fn escaped_underscore_and_dash_stay_in_the_tag() {
        // What the editor writes for "#meu_projeto #a-b" (review M2).
        assert_eq!(tags(r"ver #meu\_projeto e #a\-b"), ["a-b", "meu_projeto"]);
        // An escaped "#" is still never a tag.
        assert!(tags(r"\#nada").is_empty());
    }

    #[test]
    fn finds_tags_in_text() {
        assert_eq!(
            tags("Abrir chamado #cliente #Script"),
            ["cliente", "script"]
        );
        assert_eq!(
            tags("#início da linha e #ação-rápida"),
            ["ação-rápida", "início"]
        );
        assert_eq!(tags("(#entre) parênteses"), ["entre"]);
    }

    #[test]
    fn ignores_headings_code_escapes_and_numbers() {
        assert!(tags("# Título\n## Subtítulo").is_empty());
        assert!(tags("\\#escapado").is_empty());
        assert!(
            tags("issue #123 e cor #fff").contains(&"fff".to_string())
                && !tags("issue #123").contains(&"123".to_string())
        );
        assert!(tags("`#dentro` do código").is_empty());
        assert!(tags("```powershell\n# comentário #nao\n```\n#sim") == ["sim"]);
        assert!(tags("````\n```\n#nao\n```\n````\n#sim") == ["sim"]);
        assert!(tags("a#b no meio da palavra").is_empty());
    }
}
