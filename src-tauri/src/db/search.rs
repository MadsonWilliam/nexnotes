//! Search (Ctrl+P): full text through FTS5 (accent-insensitive, prefix), plus
//! `#tag` filters. Fuzzy title matching happens on the screen over `titles()`.

use rusqlite::{ToSql, params};
use serde::Serialize;

use super::{Db, DbError, notes::NoteSummary};

/// Snippet markers: private-use characters the screen turns into <mark>.
pub const HIT_OPEN: char = '\u{E000}';
pub const HIT_CLOSE: char = '\u{E001}';

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Hit {
    pub id: String,
    pub title: String,
    pub pinned: bool,
    pub updated_at: i64,
    /// Body excerpt with the matches between HIT_OPEN and HIT_CLOSE ("" for tag-only searches).
    pub snippet: String,
}

#[derive(Debug, Default, PartialEq, Eq)]
pub struct Query {
    pub terms: Vec<String>,
    pub tags: Vec<String>,
}

/// "pausa #cliente agente" -> terms [pausa, agente], tags [cliente].
pub fn parse(q: &str) -> Query {
    let mut out = Query::default();
    for word in q.split_whitespace() {
        if let Some(tag) = word.strip_prefix('#') {
            let tag: String = tag
                .chars()
                .filter(|c| c.is_alphanumeric() || *c == '_' || *c == '-')
                .collect();
            if !tag.is_empty() {
                out.tags.push(tag.to_lowercase());
            }
        } else {
            // Only letters/digits reach FTS: no operators, no syntax errors from user input.
            let term: String = word.chars().filter(|c| c.is_alphanumeric()).collect();
            if !term.is_empty() {
                out.terms.push(term);
            }
        }
    }
    out
}

/// Each term as a quoted prefix ("paus"*), all required (AND).
fn fts_expression(terms: &[String]) -> String {
    terms
        .iter()
        .map(|t| format!("\"{t}\"*"))
        .collect::<Vec<_>>()
        .join(" ")
}

pub fn search(db: &Db, q: &str, limit: u32) -> Result<Vec<Hit>, DbError> {
    let query = parse(q);
    let limit = limit.clamp(1, 200) as i64;
    if query.terms.is_empty() && query.tags.is_empty() {
        return Ok(Vec::new());
    }
    let mut sql = String::new();
    let mut args: Vec<Box<dyn ToSql>> = Vec::new();
    if query.terms.is_empty() {
        sql.push_str(
            "SELECT n.id, n.title, n.pinned, n.updated_at, '' FROM notes n
             WHERE n.deleted_at IS NULL AND n.is_blank = 0",
        );
    } else {
        sql.push_str(&format!(
            "SELECT n.id, n.title, n.pinned, n.updated_at,
                    snippet(notes_fts, 1, char({}), char({}), '…', 14)
             FROM notes_fts JOIN notes n ON n.seq = notes_fts.rowid
             WHERE notes_fts MATCH ?1 AND n.deleted_at IS NULL AND n.is_blank = 0",
            HIT_OPEN as u32, HIT_CLOSE as u32
        ));
        args.push(Box::new(fts_expression(&query.terms)));
    }
    for tag in &query.tags {
        args.push(Box::new(tag.clone()));
        sql.push_str(&format!(
            " AND EXISTS (SELECT 1 FROM note_tags t WHERE t.note_id = n.id AND t.tag = ?{})",
            args.len()
        ));
    }
    if query.terms.is_empty() {
        sql.push_str(" ORDER BY n.pinned DESC, n.updated_at DESC");
    } else {
        // Title matches weigh more than body matches.
        sql.push_str(" ORDER BY bm25(notes_fts, 5.0, 1.0), n.pinned DESC, n.updated_at DESC");
    }
    args.push(Box::new(limit));
    sql.push_str(&format!(" LIMIT ?{}", args.len()));

    let conn = db.conn();
    let mut stmt = conn.prepare(&sql)?;
    let refs: Vec<&dyn ToSql> = args.iter().map(|a| a.as_ref()).collect();
    let rows = stmt.query_map(refs.as_slice(), |r| {
        Ok(Hit {
            id: r.get(0)?,
            title: r.get(1)?,
            pinned: r.get::<_, i64>(2)? == 1,
            updated_at: r.get(3)?,
            snippet: r.get(4)?,
        })
    })?;
    Ok(rows.collect::<Result<_, _>>()?)
}

/// Every live, non-blank note (for fuzzy title matching and the "recent" list).
pub fn titles(db: &Db) -> Result<Vec<NoteSummary>, DbError> {
    let conn = db.conn();
    let mut stmt = conn.prepare_cached(
        "SELECT id, title, pinned, char_count, updated_at FROM notes
         WHERE deleted_at IS NULL AND is_blank = 0
         ORDER BY pinned DESC, last_opened_at DESC, seq DESC LIMIT ?1",
    )?;
    let rows = stmt.query_map(params![20_000], |r| {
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::{notes, test_util::fresh};

    fn ids(h: &[Hit]) -> Vec<String> {
        h.iter().map(|x| x.title.clone()).collect()
    }

    #[test]
    fn parses_terms_and_tags_safely() {
        assert_eq!(
            parse("pausa #Cliente \"OR\" a*b NEAR( ##x"),
            Query {
                terms: vec!["pausa".into(), "OR".into(), "ab".into(), "NEAR".into()],
                tags: vec!["cliente".into(), "x".into()]
            }
        );
    }

    #[test]
    fn finds_by_word_prefix_and_without_accents() {
        let (_d, db) = fresh();
        notes::create(&db, "Pausa do agente\nPowerShell Stop-Service").unwrap();
        notes::create(&db, "Configuração da impressora").unwrap();
        assert_eq!(
            ids(&search(&db, "powershell", 10).unwrap()),
            ["Pausa do agente"]
        );
        assert_eq!(ids(&search(&db, "paus", 10).unwrap()), ["Pausa do agente"]);
        assert_eq!(
            ids(&search(&db, "configuracao", 10).unwrap()),
            ["Configuração da impressora"]
        );
        assert_eq!(
            ids(&search(&db, "IMPRESS", 10).unwrap()),
            ["Configuração da impressora"]
        );
        assert!(search(&db, "inexistente", 10).unwrap().is_empty());
    }

    #[test]
    fn all_terms_are_required_and_snippet_marks_the_match() {
        let (_d, db) = fresh();
        notes::create(&db, "Nota A\nservidor de arquivos").unwrap();
        notes::create(&db, "Nota B\nservidor de banco").unwrap();
        let h = search(&db, "servidor banco", 10).unwrap();
        assert_eq!(ids(&h), ["Nota B"]);
        assert!(
            h[0].snippet
                .contains(&format!("{HIT_OPEN}servidor{HIT_CLOSE}"))
        );
    }

    #[test]
    fn tag_filters_and_trash_is_excluded() {
        let (_d, db) = fresh();
        notes::create(&db, "Um #cliente\nimpressora").unwrap();
        let b = notes::create(&db, "Dois #cliente #urgente\nimpressora").unwrap();
        notes::create(&db, "Três\nimpressora").unwrap();
        assert_eq!(search(&db, "#cliente", 10).unwrap().len(), 2);
        assert_eq!(
            ids(&search(&db, "#cliente #urgente", 10).unwrap()),
            ["Dois #cliente #urgente"]
        );
        assert_eq!(search(&db, "impressora #cliente", 10).unwrap().len(), 2);
        notes::trash(&db, &b.id).unwrap();
        assert_eq!(search(&db, "#cliente", 10).unwrap().len(), 1);
        assert_eq!(search(&db, "impressora", 10).unwrap().len(), 2);
    }

    #[test]
    fn hostile_input_is_harmless() {
        let (_d, db) = fresh();
        notes::create(&db, "segura").unwrap();
        for q in [
            "\"",
            "*",
            "a\" OR \"b",
            "NOT",
            "(((",
            "segura'; DROP TABLE notes; --",
            "#",
            "##",
        ] {
            assert!(search(&db, q, 10).is_ok(), "{q:?}");
        }
        assert_eq!(search(&db, "segura", 10).unwrap().len(), 1);
    }

    #[test]
    fn five_thousand_notes_search_fast() {
        let (_d, db) = fresh();
        for i in 0..5_000 {
            notes::create(
                &db,
                &format!(
                    "Nota {i}\ntexto comum de exemplo #tag{} palavra{}",
                    i % 50,
                    i
                ),
            )
            .unwrap();
        }
        let t = std::time::Instant::now();
        let h = search(&db, "palavra4999", 50).unwrap();
        let tagged = search(&db, "#tag7 exemplo", 50).unwrap();
        let ms = t.elapsed().as_millis();
        assert_eq!(h.len(), 1);
        assert_eq!(tagged.len(), 50);
        let cap = if cfg!(debug_assertions) { 500 } else { 50 };
        assert!(ms < cap, "search took {ms} ms");
        assert_eq!(titles(&db).unwrap().len(), 5_000);
    }
}
