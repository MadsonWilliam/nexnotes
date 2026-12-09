//! Export every note as Markdown files, and import `.md`/`.txt` files as new notes (M4).
//!
//! Export never overwrites: it writes into a new folder. Import never touches an
//! existing note: each file becomes a new one.

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::time::{Duration, UNIX_EPOCH};

use serde::Serialize;

use super::notes::{self, MAX_BODY_BYTES};
use super::{Db, DbError};

pub const MAX_IMPORT_FILES: usize = 5000;
const TRASH_DIR: &str = "Lixeira";
const MAX_NAME_CHARS: usize = 80;

fn io(e: impl std::fmt::Display) -> DbError {
    DbError::Io(e.to_string())
}

/// A file name Windows accepts, from a note title.
pub fn file_name(title: &str) -> String {
    let mut s: String = title
        .chars()
        .map(|c| match c {
            '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|' => '_',
            c if c.is_control() => '_',
            c => c,
        })
        .take(MAX_NAME_CHARS)
        .collect();
    // Windows drops trailing dots and spaces.
    while s.ends_with(['.', ' ']) {
        s.pop();
    }
    let s = s.trim_start().to_string();
    if s.is_empty() {
        return "Sem título".into();
    }
    let stem = s.split('.').next().unwrap_or("").trim_end().to_uppercase();
    // Device names, also with superscript digits, which Windows reserves too (review M4-S7).
    let port = |p: &str| {
        stem.strip_prefix(p).is_some_and(|d| {
            let mut c = d.chars();
            matches!(
                (c.next(), c.next()),
                (Some('0'..='9' | '¹' | '²' | '³'), None)
            )
        })
    };
    let reserved = matches!(
        stem.as_str(),
        "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$"
    ) || port("COM")
        || port("LPT");
    if reserved { format!("_{s}") } else { s }
}

/// `name.md`, or `name (2).md`… when taken (case-insensitive, like Windows).
fn unique(used: &mut HashSet<String>, name: &str) -> String {
    let mut candidate = format!("{name}.md");
    let mut n = 2;
    while !used.insert(candidate.to_lowercase()) {
        candidate = format!("{name} ({n}).md");
        n += 1;
    }
    candidate
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Exported {
    pub folder: String,
    pub notes: usize,
    pub trashed: usize,
    /// Notes that could not be written; the others still are (review M4-S7).
    pub skipped: Vec<Skipped>,
}

/// A new folder inside `parent`: "NexNotes 2026-12-09 1412", or "… (2)".
fn new_folder(parent: &Path, label: &str) -> Result<PathBuf, DbError> {
    let mut n = 1;
    loop {
        let name = if n == 1 {
            label.to_string()
        } else {
            format!("{label} ({n})")
        };
        let p = parent.join(name);
        match std::fs::create_dir(&p) {
            Ok(()) => return Ok(p),
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists && n < 1000 => n += 1,
            Err(e) => return Err(io(e)),
        }
    }
}

fn set_times(path: &Path, updated_ms: i64) {
    let t = UNIX_EPOCH + Duration::from_millis(updated_ms.max(0) as u64);
    if let Ok(f) = std::fs::OpenOptions::new().write(true).open(path) {
        let _ = f.set_modified(t);
    }
}

/// Writes every note (and, apart, the Trash) as `.md` into a new folder in `parent`.
/// The file holds the note's text exactly; its date is the note's last change.
pub fn export_all(db: &Db, parent: &Path, label: &str) -> Result<Exported, DbError> {
    let rows: Vec<(String, String, i64, bool)> = {
        let conn = db.conn();
        let mut stmt = conn.prepare(
            "SELECT title, body, updated_at, deleted_at IS NOT NULL FROM notes
             WHERE is_blank = 0 ORDER BY created_at, seq",
        )?;
        stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))?
            .collect::<Result<_, _>>()?
    };
    let folder = new_folder(parent, label)?;
    let trash = folder.join(TRASH_DIR);
    let (mut used, mut used_trash) = (HashSet::new(), HashSet::new());
    let (mut notes_n, mut trashed) = (0, 0);
    let mut skipped = Vec::new();
    for (title, body, updated, deleted) in rows {
        let (dir, used) = if deleted {
            std::fs::create_dir_all(&trash).map_err(io)?;
            (&trash, &mut used_trash)
        } else {
            (&folder, &mut used)
        };
        let file = unique(used, &file_name(&title));
        let path = dir.join(&file);
        if let Err(e) = std::fs::write(&path, body.as_bytes()) {
            let _ = std::fs::remove_file(&path);
            skipped.push(Skipped {
                file,
                reason: format!("não gravou ({e})"),
            });
            continue;
        }
        set_times(&path, updated);
        if deleted { trashed += 1 } else { notes_n += 1 }
    }
    Ok(Exported {
        folder: folder.display().to_string(),
        notes: notes_n,
        trashed,
        skipped,
    })
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Skipped {
    pub file: String,
    pub reason: String,
}

#[derive(Debug, Default, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Imported {
    pub imported: usize,
    pub skipped: Vec<Skipped>,
}

/// Text of a file to import, or why not.
pub fn read_text(path: &Path) -> Result<String, String> {
    let meta = std::fs::metadata(path).map_err(|e| format!("não abriu ({e})"))?;
    if !meta.is_file() {
        return Err("não é um arquivo".into());
    }
    if meta.len() > MAX_BODY_BYTES as u64 {
        return Err(format!(
            "grande demais ({:.1} MB; o limite é {} MB)",
            meta.len() as f64 / 1_048_576.0,
            MAX_BODY_BYTES / 1_048_576
        ));
    }
    // Never more than the limit in memory, even if the file grows meanwhile (review M4-S8).
    let mut bytes = Vec::new();
    std::fs::File::open(path)
        .and_then(|f| {
            use std::io::Read;
            f.take(MAX_BODY_BYTES as u64 + 1).read_to_end(&mut bytes)
        })
        .map_err(|e| format!("não abriu ({e})"))?;
    if bytes.len() > MAX_BODY_BYTES {
        return Err("grande demais".into());
    }
    let bytes = bytes.strip_prefix(b"\xEF\xBB\xBF").unwrap_or(&bytes);
    let text = std::str::from_utf8(bytes).map_err(|_| "não é texto UTF-8".to_string())?;
    if text.contains('\0') {
        return Err("não é texto".into());
    }
    let text = text.replace("\r\n", "\n");
    if notes::is_blank(&text) {
        return Err("está vazio".into());
    }
    Ok(text)
}

/// Each file becomes a new note (never overwrites one). The open note stays the last one.
pub fn import_files(db: &Db, files: &[PathBuf]) -> Imported {
    let mut out = Imported::default();
    for (i, path) in files.iter().enumerate() {
        let file = path
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default();
        if i >= MAX_IMPORT_FILES {
            out.skipped.push(Skipped {
                file,
                reason: format!("mais de {MAX_IMPORT_FILES} arquivos de uma vez"),
            });
            continue;
        }
        let result = read_text(path)
            .and_then(|text| notes::create_with(db, &text, false).map_err(|e| e.to_string()));
        match result {
            Ok(_) => out.imported += 1,
            Err(reason) => out.skipped.push(Skipped { file, reason }),
        }
    }
    out
}

/// For tests and export checks: bodies of live notes, oldest first.
#[cfg(test)]
fn bodies(db: &Db) -> Vec<String> {
    let conn = db.conn();
    let mut s = conn
        .prepare("SELECT body FROM notes WHERE deleted_at IS NULL AND is_blank = 0 ORDER BY created_at, seq")
        .unwrap();
    s.query_map([], |r| r.get(0))
        .unwrap()
        .map(Result::unwrap)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::test_util::fresh;

    #[test]
    fn titles_become_safe_file_names() {
        assert_eq!(
            file_name("Script: limpar C:\\temp?"),
            "Script_ limpar C__temp_"
        );
        assert_eq!(file_name("CON"), "_CON");
        assert_eq!(file_name("com1.txt"), "_com1.txt");
        assert_eq!(file_name("COMPRAS"), "COMPRAS");
        assert_eq!(file_name("COM¹"), "_COM¹");
        assert_eq!(file_name("conout$"), "_conout$");
        assert_eq!(file_name("LPT10"), "LPT10");
        assert_eq!(file_name("fim. . "), "fim");
        assert_eq!(file_name("   "), "Sem título");
        // No separator is left: the file stays inside the export folder.
        assert_eq!(file_name("..\\..\\Windows"), ".._.._Windows");
        assert_eq!(file_name(&"á".repeat(200)).chars().count(), 80);
    }

    #[test]
    fn export_then_import_gives_the_same_text() {
        let (dir, db) = fresh();
        let texts = [
            "Ação rápida\n\ncom acentos ção é ü 🚀",
            "Ação rápida\n\noutra com o mesmo título",
            "ação rápida\n\nmesmo título em minúsculas",
            "Script: C:\\temp\n\n```powershell\nGet-ChildItem\n```",
        ];
        for t in texts {
            notes::create(&db, t).unwrap();
        }
        let gone = notes::create(&db, "Na lixeira").unwrap();
        notes::trash(&db, &gone.id).unwrap();

        let out = dir.path().join("export");
        std::fs::create_dir_all(&out).unwrap();
        let e = export_all(&db, &out, "NexNotes teste").unwrap();
        assert_eq!((e.notes, e.trashed), (4, 1));
        let folder = PathBuf::from(&e.folder);
        assert!(folder.join("Lixeira").join("Na lixeira.md").exists());
        // a second export never overwrites the first
        let e2 = export_all(&db, &out, "NexNotes teste").unwrap();
        assert_ne!(e2.folder, e.folder);

        let mut files: Vec<PathBuf> = std::fs::read_dir(&folder)
            .unwrap()
            .flatten()
            .map(|f| f.path())
            .filter(|p| p.is_file())
            .collect();
        files.sort();
        assert_eq!(files.len(), 4, "same titles got (2), (3)");

        let (_d2, other) = fresh();
        let r = import_files(&other, &files);
        assert_eq!(r.imported, 4);
        let mut a = bodies(&db);
        let mut b = bodies(&other);
        a.sort();
        b.sort();
        assert_eq!(a, b);
    }

    #[test]
    fn import_skips_what_is_not_a_text_note_and_never_changes_the_open_note() {
        let (dir, db) = fresh();
        let open = notes::create(&db, "A nota aberta").unwrap();
        let p = |n: &str| dir.path().join(n);
        std::fs::write(p("ok.md"), "\u{feff}# Com BOM\r\nlinha\r\n").unwrap();
        std::fs::write(p("binario.md"), [0u8, 1, 2, 3]).unwrap();
        std::fs::write(p("latin1.txt"), [0x63, 0xE7, 0x61]).unwrap();
        std::fs::write(p("vazio.md"), "  \n ").unwrap();
        std::fs::write(p("grande.md"), vec![b'x'; MAX_BODY_BYTES + 1]).unwrap();
        let files: Vec<PathBuf> = [
            "ok.md",
            "binario.md",
            "latin1.txt",
            "vazio.md",
            "grande.md",
            "sumiu.md",
        ]
        .iter()
        .map(|n| p(n))
        .collect();
        let r = import_files(&db, &files);
        assert_eq!(r.imported, 1);
        assert_eq!(r.skipped.len(), 5);
        assert!(
            bodies(&db).contains(&"# Com BOM\nlinha\n".to_string()),
            "BOM and CRLF cleaned"
        );
        assert_eq!(
            notes::last(&db).unwrap().unwrap().id,
            open.id,
            "the open note stays the last one"
        );
    }
}
