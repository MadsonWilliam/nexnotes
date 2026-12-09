//! Backups of the notes database (M4, Crítico).
//!
//! - A copy is made with `VACUUM INTO` (consistent even while the app writes, the
//!   same method used before migrations), written as `*.partial`, **checked**
//!   (opens, `integrity_check`, schema version, counts notes) and only then
//!   renamed to its final name. A bad copy is deleted; the previous ones stay.
//! - Automatic copies: at most one per day; kept 7 daily + 4 weekly (D-065).
//! - Copies taken before a restore are kept apart (the newest 5).
//! - Only files whose names this module wrote are ever deleted: a folder the
//!   user picked (OneDrive, a pendrive) may hold anything else.

use std::path::{Path, PathBuf};

use rusqlite::{Connection, OpenFlags};
use serde::Serialize;

use super::{Db, DbError, migrations};

pub const DIR: &str = "backups";
const AUTO: &str = "nexnotes-";
const BEFORE_RESTORE: &str = "antes-de-restaurar-";
const PRE_MIGRATION: &str = "pre-migracao-";
const EXT: &str = ".db";
const PARTIAL: &str = ".partial";

pub const DAY_MS: i64 = 86_400_000;
pub const KEEP_DAILY: usize = 7;
pub const KEEP_WEEKLY: usize = 4;
pub const KEEP_BEFORE_RESTORE: usize = 5;
pub const KEEP_BEFORE_RESTORE_MS: i64 = 30 * DAY_MS;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Kind {
    /// The daily copy.
    Auto,
    /// The state just before a restore.
    BeforeRestore,
    /// Taken by the app before a schema migration (E02).
    PreMigration,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    pub name: String,
    pub kind: Kind,
    /// When it was taken (ms since 1970, UTC).
    pub at: i64,
    pub bytes: u64,
    #[serde(skip)]
    pub path: PathBuf,
}

fn io(e: impl std::fmt::Display) -> DbError {
    DbError::Io(e.to_string())
}

// ---------- dates (UTC, no dependency) ----------

/// (year, month, day) for days since 1970-01-01 (Howard Hinnant's algorithm).
fn civil(days: i64) -> (i64, u32, u32) {
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let m = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    (yoe + era * 400 + i64::from(m <= 2), m, d)
}

fn days_from_civil(y: i64, m: u32, d: u32) -> i64 {
    let y = y - i64::from(m <= 2);
    let era = y.div_euclid(400);
    let yoe = y.rem_euclid(400);
    let mp = (i64::from(m) + 9) % 12;
    let doy = (153 * mp + 2) / 5 + i64::from(d) - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

/// "20261209-141230" (UTC).
pub fn stamp(ms: i64) -> String {
    let secs = ms.div_euclid(1000);
    let (y, m, d) = civil(secs.div_euclid(86_400));
    let s = secs.rem_euclid(86_400);
    format!(
        "{y:04}{m:02}{d:02}-{:02}{:02}{:02}",
        s / 3600,
        s % 3600 / 60,
        s % 60
    )
}

fn parse_stamp(s: &str) -> Option<i64> {
    let b = s.as_bytes();
    if b.len() != 15
        || b[8] != b'-'
        || !s[..8]
            .bytes()
            .chain(s[9..].bytes())
            .all(|c| c.is_ascii_digit())
    {
        return None;
    }
    let n = |r: std::ops::Range<usize>| s[r].parse::<i64>().ok();
    let (y, mo, d) = (n(0..4)?, n(4..6)?, n(6..8)?);
    let (h, mi, se) = (n(9..11)?, n(11..13)?, n(13..15)?);
    if !(1..=12).contains(&mo) || !(1..=31).contains(&d) || h > 23 || mi > 59 || se > 59 {
        return None;
    }
    let days = days_from_civil(y, mo as u32, d as u32);
    Some((days * 86_400 + h * 3600 + mi * 60 + se) * 1000)
}

fn day_of(ms: i64) -> i64 {
    ms.div_euclid(DAY_MS)
}

/// Weeks start on Monday (1970-01-01 was a Thursday).
fn week_of(ms: i64) -> i64 {
    (day_of(ms) + 3).div_euclid(7)
}

// ---------- names ----------

fn name_for(kind: Kind, at: i64) -> String {
    match kind {
        Kind::Auto => format!("{AUTO}{}{EXT}", stamp(at)),
        Kind::BeforeRestore => format!("{BEFORE_RESTORE}{}{EXT}", stamp(at)),
        Kind::PreMigration => format!("{PRE_MIGRATION}{at}{EXT}"),
    }
}

/// What a file name says about a backup, if this module could have written it.
pub fn parse_name(name: &str) -> Option<(Kind, i64)> {
    let base = name.strip_suffix(EXT)?;
    if let Some(s) = base.strip_prefix(AUTO) {
        return Some((Kind::Auto, parse_stamp(s)?));
    }
    if let Some(s) = base.strip_prefix(BEFORE_RESTORE) {
        return Some((Kind::BeforeRestore, parse_stamp(s)?));
    }
    // "pre-migracao-v2-1765200000000" (E02)
    let rest = base.strip_prefix(PRE_MIGRATION)?.strip_prefix('v')?;
    let (_v, ms) = rest.split_once('-')?;
    Some((Kind::PreMigration, ms.parse().ok()?))
}

/// Backups in `dir`, newest first. Other files are ignored.
pub fn list(dir: &Path) -> Vec<Entry> {
    let Ok(rd) = std::fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut out: Vec<Entry> = rd
        .flatten()
        .filter_map(|e| {
            let name = e.file_name().into_string().ok()?;
            let (kind, at) = parse_name(&name)?;
            let meta = e.metadata().ok().filter(|m| m.is_file())?;
            Some(Entry {
                name,
                kind,
                at,
                bytes: meta.len(),
                path: e.path(),
            })
        })
        .collect();
    out.sort_by(|a, b| b.at.cmp(&a.at).then_with(|| b.name.cmp(&a.name)));
    out
}

/// Copies dated more than an hour ahead of the clock (the clock was ahead once,
/// or is behind now). Never deleted, never counted as "the newest" (review M4-S2).
fn in_future(e: &Entry, now: i64) -> bool {
    e.at > now + 3_600_000
}

/// A daily copy is due: none yet (ignoring future-dated ones), or the newest is a day old.
pub fn due(dir: &Path, now: i64) -> bool {
    match list(dir)
        .into_iter()
        .find(|e| e.kind == Kind::Auto && !in_future(e, now))
    {
        None => true,
        Some(e) => now - e.at >= DAY_MS,
    }
}

// ---------- checking ----------

/// Opens a copy read-only and checks it. Returns the number of notes (not in the Trash).
pub fn verify(path: &Path) -> Result<i64, DbError> {
    let flags = OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX;
    let conn = Connection::open_with_flags(path, flags)?;
    let ok: String = conn.query_row("PRAGMA integrity_check", [], |r| r.get(0))?;
    if ok != "ok" {
        return Err(io("a cópia está danificada"));
    }
    let version: i64 = conn.pragma_query_value(None, "user_version", |r| r.get(0))?;
    if version > migrations::LATEST {
        return Err(DbError::NewerSchema {
            found: version,
            supported: migrations::LATEST,
        });
    }
    if version < 1 {
        return Err(io("o arquivo não é um banco de notas do NexNotes"));
    }
    Ok(conn.query_row(
        "SELECT count(*) FROM notes WHERE deleted_at IS NULL AND is_blank = 0",
        [],
        |r| r.get(0),
    )?)
}

// ---------- making copies ----------

fn sync_file(path: &Path) -> std::io::Result<()> {
    std::fs::OpenOptions::new()
        .write(true)
        .open(path)?
        .sync_all()
}

/// Puts a checked file at its final name (atomic rename).
fn finish(partial: &Path, fin: &Path) -> Result<(), DbError> {
    if let Err(e) = verify(partial) {
        let _ = std::fs::remove_file(partial);
        return Err(e);
    }
    sync_file(partial).map_err(io)?;
    std::fs::rename(partial, fin).map_err(|e| {
        let _ = std::fs::remove_file(partial);
        io(e)
    })
}

/// Copies the open database into `dir`, checked. Returns the new entry.
pub fn create(db: &Db, dir: &Path, kind: Kind, now: i64) -> Result<Entry, DbError> {
    std::fs::create_dir_all(dir).map_err(io)?;
    let name = name_for(kind, now);
    let fin = dir.join(&name);
    if let Some(e) = list(dir).into_iter().find(|e| e.name == name) {
        return Ok(e); // same second: already there
    }
    let partial = dir.join(format!("{name}{PARTIAL}"));
    let _ = std::fs::remove_file(&partial); // leftover of a crash
    db.conn()
        .execute("VACUUM INTO ?1", [partial.to_string_lossy().as_ref()])
        .inspect_err(|_| {
            let _ = std::fs::remove_file(&partial);
        })?;
    finish(&partial, &fin)?;
    let bytes = std::fs::metadata(&fin).map(|m| m.len()).unwrap_or(0);
    Ok(Entry {
        name,
        kind,
        at: now,
        bytes,
        path: fin,
    })
}

/// Copies a finished backup into another folder (OneDrive, another disk), checked.
pub fn copy_to(entry: &Entry, dir: &Path) -> Result<Entry, DbError> {
    std::fs::create_dir_all(dir).map_err(io)?;
    let fin = dir.join(&entry.name);
    let partial = dir.join(format!("{}{PARTIAL}", entry.name));
    let _ = std::fs::remove_file(&partial);
    std::fs::copy(&entry.path, &partial).map_err(|e| {
        let _ = std::fs::remove_file(&partial);
        io(e)
    })?;
    finish(&partial, &fin)?;
    Ok(Entry {
        path: fin,
        ..entry.clone()
    })
}

// ---------- rotation ----------

/// The automatic copies to keep: the newest of each of the last `KEEP_DAILY`
/// days that have one, then the newest of each of the `KEEP_WEEKLY` weeks
/// before those. Copies from before a restore: the newest `KEEP_BEFORE_RESTORE`
/// and every one younger than `KEEP_BEFORE_RESTORE_MS` (trying several restores
/// in a row must not lose the state from before the first one, review M4-S4).
/// Future-dated copies and pre-migration copies are never deleted here.
pub fn to_delete(entries: &[Entry], now: i64) -> Vec<&Entry> {
    use std::collections::HashSet;
    let mut keep: HashSet<&str> = HashSet::new();
    for e in entries.iter().filter(|e| in_future(e, now)) {
        keep.insert(e.name.as_str());
    }

    let autos: Vec<&Entry> = entries
        .iter()
        .filter(|e| e.kind == Kind::Auto && !in_future(e, now))
        .collect(); // newest first
    let mut days = HashSet::new();
    let mut oldest_kept_day = i64::MAX;
    for e in &autos {
        if days.len() == KEEP_DAILY && !days.contains(&day_of(e.at)) {
            break;
        }
        if days.insert(day_of(e.at)) {
            keep.insert(e.name.as_str());
            oldest_kept_day = oldest_kept_day.min(day_of(e.at));
        }
    }
    let mut weeks = HashSet::new();
    for e in autos.iter().filter(|e| day_of(e.at) < oldest_kept_day) {
        if weeks.len() == KEEP_WEEKLY {
            break;
        }
        if weeks.insert(week_of(e.at)) {
            keep.insert(e.name.as_str());
        }
    }
    for (i, e) in entries
        .iter()
        .filter(|e| e.kind == Kind::BeforeRestore)
        .enumerate()
    {
        if i < KEEP_BEFORE_RESTORE || now - e.at < KEEP_BEFORE_RESTORE_MS {
            keep.insert(e.name.as_str());
        }
    }
    entries
        .iter()
        .filter(|e| e.kind != Kind::PreMigration && !keep.contains(e.name.as_str()))
        .collect()
}

/// Deletes the copies rotation no longer keeps. Returns how many went.
pub fn rotate(dir: &Path, now: i64) -> usize {
    let entries = list(dir);
    let mut n = 0;
    for e in to_delete(&entries, now) {
        if std::fs::remove_file(&e.path).is_ok() {
            n += 1;
            // A database moved aside as it was may have its WAL files next to it.
            for side in ["-wal", "-shm"] {
                let _ = std::fs::remove_file(format!("{}{side}", e.path.display()));
            }
        }
    }
    // Leftovers of an interrupted copy (only ours).
    if let Ok(rd) = std::fs::read_dir(dir) {
        for f in rd.flatten() {
            let name = f.file_name().to_string_lossy().into_owned();
            if let Some(base) = name.strip_suffix(PARTIAL)
                && parse_name(base).is_some()
            {
                let _ = std::fs::remove_file(f.path());
            }
        }
    }
    n
}

/// A backup name chosen on the screen: only plain names this module recognises
/// (no folders, no `..`), so a restore can never read an arbitrary file.
pub fn find(dir: &Path, name: &str) -> Option<Entry> {
    if name.contains(['/', '\\', ':']) || name.contains("..") {
        return None;
    }
    list(dir).into_iter().find(|e| e.name == name)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::{notes, test_util::fresh};

    /// 2026-12-09 14:12:30 UTC
    const T: i64 = 1_796_825_550_000;

    #[test]
    fn stamps_round_trip_and_reject_garbage() {
        assert_eq!(stamp(T), "20261209-141230");
        assert_eq!(parse_stamp("20261209-141230"), Some(T));
        assert_eq!(stamp(0), "19700101-000000");
        // leap day and year change
        let leap = parse_stamp("20280229-235959").unwrap();
        assert_eq!(stamp(leap), "20280229-235959");
        assert_eq!(stamp(leap + 1000), "20280301-000000");
        for bad in [
            "2026129-141230",
            "20261309-141230",
            "20261209-246000",
            "20261209x141230",
            "abcdefgh-ijklmn",
        ] {
            assert_eq!(parse_stamp(bad), None, "{bad}");
        }
    }

    #[test]
    fn only_our_names_are_backups() {
        assert_eq!(
            parse_name("nexnotes-20261209-141230.db"),
            Some((Kind::Auto, T))
        );
        assert_eq!(
            parse_name("antes-de-restaurar-20261209-141230.db"),
            Some((Kind::BeforeRestore, T))
        );
        assert_eq!(
            parse_name("pre-migracao-v2-1765200000000.db"),
            Some((Kind::PreMigration, 1_765_200_000_000))
        );
        for other in [
            "nexnotes.db",
            "nexnotes-x.db",
            "foto.jpg",
            "nexnotes-20261209-141230.db.partial",
            "Notas.db",
        ] {
            assert_eq!(parse_name(other), None, "{other}");
        }
    }

    fn entry(kind: Kind, at: i64) -> Entry {
        Entry {
            name: name_for(kind, at),
            kind,
            at,
            bytes: 1,
            path: PathBuf::new(),
        }
    }

    #[test]
    fn rotation_keeps_seven_days_and_four_weeks() {
        // One copy every day for 60 days, plus a second copy on the newest day.
        let mut all: Vec<Entry> = (0..60).map(|d| entry(Kind::Auto, T - d * DAY_MS)).collect();
        all.push(entry(Kind::Auto, T - 3_600_000));
        all.sort_by_key(|a| std::cmp::Reverse(a.at));
        let gone: Vec<i64> = to_delete(&all, T).iter().map(|e| e.at).collect();
        let kept: Vec<&Entry> = all.iter().filter(|e| !gone.contains(&e.at)).collect();
        assert_eq!(kept.len(), KEEP_DAILY + KEEP_WEEKLY);
        // the 7 newest days, newest copy of each
        for d in 0..7 {
            assert!(kept.iter().any(|e| e.at == T - d * DAY_MS), "day {d}");
        }
        assert!(
            gone.contains(&(T - 3_600_000)),
            "older copy of the same day goes"
        );
        // 4 distinct older weeks
        let weeks: std::collections::HashSet<i64> =
            kept.iter().skip(7).map(|e| week_of(e.at)).collect();
        assert_eq!(weeks.len(), 4);
    }

    #[test]
    fn rotation_never_touches_pre_migration_and_keeps_five_restores() {
        let mut all = vec![entry(Kind::PreMigration, T - 400 * DAY_MS)];
        for i in 0..8 {
            all.push(entry(Kind::BeforeRestore, T - i * 60_000));
        }
        all.sort_by_key(|a| std::cmp::Reverse(a.at));
        let gone = to_delete(&all, T + 40 * DAY_MS);
        assert_eq!(gone.len(), 3);
        assert!(
            gone.iter()
                .all(|e| e.kind == Kind::BeforeRestore && e.at <= T - 5 * 60_000)
        );
    }

    #[test]
    fn a_copy_is_checked_and_rotation_spares_other_files() {
        let (dir, db) = fresh();
        notes::create(&db, "nota um").unwrap();
        notes::create(&db, "nota dois").unwrap();
        let bdir = dir.path().join(DIR);
        let e = create(&db, &bdir, Kind::Auto, T).unwrap();
        assert_eq!(verify(&e.path).unwrap(), 2);
        assert!(!due(&bdir, T + 1000));
        assert!(due(&bdir, T + DAY_MS));
        assert!(due(&bdir, T - 2 * 3_600_000), "clock went back");
        // the user's own file in the same folder is never deleted
        std::fs::write(bdir.join("minha-planilha.xlsx"), b"x").unwrap();
        std::fs::write(bdir.join("nexnotes-20200101-000000.db.partial"), b"x").unwrap();
        for d in 1..20 {
            std::fs::copy(&e.path, bdir.join(name_for(Kind::Auto, T - d * DAY_MS))).unwrap();
        }
        rotate(&bdir, T);
        assert!(bdir.join("minha-planilha.xlsx").exists());
        assert!(!bdir.join("nexnotes-20200101-000000.db.partial").exists());
        assert!(list(&bdir).len() <= KEEP_DAILY + KEEP_WEEKLY);
        assert!(bdir.join(&e.name).exists(), "the newest stays");
    }

    #[test]
    fn a_future_dated_copy_neither_blocks_nor_forces_backups_and_is_kept() {
        let dir = tempfile::tempdir().unwrap();
        let d = dir.path();
        // The clock was a month ahead once: a copy "from the future".
        std::fs::write(d.join(name_for(Kind::Auto, T + 30 * DAY_MS)), b"x").unwrap();
        assert!(due(d, T), "no real copy yet");
        std::fs::write(d.join(name_for(Kind::Auto, T)), b"x").unwrap();
        assert!(!due(d, T + 1000), "not on every hide (review M4-S2)");
        assert!(due(d, T + DAY_MS));
        // rotation keeps it and still keeps 7 real days
        for i in 1..15 {
            std::fs::write(d.join(name_for(Kind::Auto, T - i * DAY_MS)), b"x").unwrap();
        }
        let all = list(d);
        let gone = to_delete(&all, T);
        assert!(!gone.iter().any(|e| e.at > T), "the future copy stays");
        let kept_real = all
            .iter()
            .filter(|e| e.at <= T && !gone.iter().any(|g| g.name == e.name))
            .count();
        assert_eq!(kept_real, KEEP_DAILY + KEEP_WEEKLY.min(2));
    }

    #[test]
    fn copies_from_before_a_restore_stay_for_30_days() {
        let mut all: Vec<Entry> = (0..8)
            .map(|i| entry(Kind::BeforeRestore, T - i * 60_000))
            .collect();
        all.sort_by_key(|a| std::cmp::Reverse(a.at));
        assert!(
            to_delete(&all, T).is_empty(),
            "eight restores in a row: all kept (review M4-S4)"
        );
    }

    #[test]
    fn a_bad_file_is_never_accepted() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("x.db");
        std::fs::write(&p, vec![0xA5u8; 8192]).unwrap();
        assert!(verify(&p).is_err());
        // a valid SQLite file that is not ours
        let other = dir.path().join("other.db");
        Connection::open(&other)
            .unwrap()
            .execute_batch("CREATE TABLE t(x)")
            .unwrap();
        assert!(verify(&other).is_err());
    }

    #[test]
    fn copy_to_another_folder_is_checked() {
        let (dir, db) = fresh();
        notes::create(&db, "nota").unwrap();
        let e = create(&db, &dir.path().join(DIR), Kind::Auto, T).unwrap();
        let extra = dir.path().join("OneDrive").join("NexNotes");
        let c = copy_to(&e, &extra).unwrap();
        assert_eq!(verify(&c.path).unwrap(), 1);
        assert_eq!(list(&extra).len(), 1);
    }

    #[test]
    fn names_from_the_screen_cannot_escape_the_folder() {
        let (dir, db) = fresh();
        notes::create(&db, "nota").unwrap();
        let bdir = dir.path().join(DIR);
        let e = create(&db, &bdir, Kind::Auto, T).unwrap();
        assert!(find(&bdir, &e.name).is_some());
        for bad in [
            r"..\nexnotes.db",
            "../x.db",
            r"C:\x\nexnotes-20261209-141230.db",
            "nexnotes.db",
        ] {
            assert!(find(&bdir, bad).is_none(), "{bad}");
        }
    }
}
