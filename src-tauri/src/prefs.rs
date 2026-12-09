//! Settings the Rust side needs before (or without) the screen: global shortcuts,
//! window behaviour, start with Windows, economy mode and the window place per
//! monitor. Stored as JSON in `app_state` like every setting (D-041). Anything
//! unknown or out of range falls back to the default: a bad value never breaks
//! the app.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::db::{Db, settings};

pub const HOTKEYS: &str = "hotkeys";
pub const WINDOW: &str = "window";
pub const SYSTEM: &str = "system";
const PLACES: &str = "places";

pub const DEFAULT_HOTKEY: &str = "Alt+/";
pub const ECONOMY_MINUTES: [u32; 4] = [5, 15, 30, 60];
/// Monitors remembered at most (a laptop that docks in many places).
const MAX_PLACES: usize = 16;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Hotkeys {
    /// Show/hide the window.
    pub global: String,
    /// Quick capture (opens a new note); `None` = off.
    pub capture: Option<String>,
}

impl Default for Hotkeys {
    fn default() -> Self {
        Self {
            global: DEFAULT_HOTKEY.into(),
            capture: None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct WindowPrefs {
    pub always_on_top: bool,
    pub hide_on_blur: bool,
}

impl Default for WindowPrefs {
    fn default() -> Self {
        Self {
            always_on_top: true,
            hide_on_blur: false,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct SystemPrefs {
    /// BLUEPRINT, section 2: on by default.
    pub autostart: bool,
    /// Close the screen after `economy_minutes` hidden (D-011).
    pub economy: bool,
    pub economy_minutes: u32,
    /// Check for updates once a day (D-070: on by default).
    pub update_check: bool,
}

impl Default for SystemPrefs {
    fn default() -> Self {
        Self {
            autostart: true,
            economy: false,
            economy_minutes: 15,
            update_check: true,
        }
    }
}

impl SystemPrefs {
    fn sanitized(mut self) -> Self {
        if !ECONOMY_MINUTES.contains(&self.economy_minutes) {
            self.economy_minutes = Self::default().economy_minutes;
        }
        self
    }
}

/// Window rectangle on one monitor, in physical pixels.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct Place {
    pub x: i32,
    pub y: i32,
    pub w: u32,
    pub h: u32,
}

/// Places keyed by monitor name.
pub type Places = BTreeMap<String, Place>;

/// Parses a stored value; garbage or a wrong shape gives the default
/// (missing fields take their own default thanks to `#[serde(default)]`).
pub fn parse<T: for<'de> Deserialize<'de> + Default>(raw: Option<&str>) -> T {
    raw.and_then(|r| serde_json::from_str(r).ok())
        .unwrap_or_default()
}

pub fn parse_system(raw: Option<&str>) -> SystemPrefs {
    parse::<SystemPrefs>(raw).sanitized()
}

pub fn parse_hotkeys(raw: Option<&str>) -> Hotkeys {
    let mut h: Hotkeys = parse(raw);
    if h.global.trim().is_empty() {
        h.global = DEFAULT_HOTKEY.into();
    }
    if h.capture.as_deref().is_some_and(|c| c.trim().is_empty()) {
        h.capture = None;
    }
    h
}

pub fn parse_places(raw: Option<&str>) -> Places {
    let mut p: Places = parse(raw);
    p.retain(|name, pl| !name.is_empty() && name.len() <= 128 && pl.w >= 100 && pl.h >= 100);
    p
}

fn read(db: Option<&Db>, name: &str) -> Option<String> {
    db.and_then(|d| settings::get(d, name).ok().flatten())
}

pub fn load_hotkeys(db: Option<&Db>) -> Hotkeys {
    parse_hotkeys(read(db, HOTKEYS).as_deref())
}
pub fn load_window(db: Option<&Db>) -> WindowPrefs {
    parse(read(db, WINDOW).as_deref())
}
pub fn load_system(db: Option<&Db>) -> SystemPrefs {
    parse_system(read(db, SYSTEM).as_deref())
}
pub fn load_places(db: Option<&Db>) -> Places {
    parse_places(read(db, PLACES).as_deref())
}

pub fn save<T: Serialize>(db: &Db, name: &str, value: &T) -> Result<(), crate::db::DbError> {
    let json = serde_json::to_string(value).expect("prefs serialize");
    settings::set(db, name, &json)
}

/// Remembers `place` for `monitor`, dropping the oldest entries past the limit.
pub fn remember_place(places: &mut Places, monitor: &str, place: Place) {
    places.insert(monitor.to_string(), place);
    while places.len() > MAX_PLACES {
        let first = places.keys().next().cloned();
        if let Some(k) = first.filter(|k| k != monitor) {
            places.remove(&k);
        } else {
            break;
        }
    }
}

pub fn save_places(db: &Db, places: &Places) -> Result<(), crate::db::DbError> {
    save(db, PLACES, places)
}

/// A rectangle (physical pixels).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Rect {
    pub x: i32,
    pub y: i32,
    pub w: u32,
    pub h: u32,
}

/// Where the window goes on a monitor whose work area is `area`: the saved
/// place if it is still at least half on that monitor (resolution or DPI may
/// have changed), shrunk to fit; otherwise `size` centred.
pub fn place_on(area: Rect, saved: Option<Place>, size: (u32, u32)) -> Rect {
    let fit = |w: u32, h: u32| (w.min(area.w).max(1), h.min(area.h).max(1));
    if let Some(p) = saved {
        let (w, h) = fit(p.w, p.h);
        let ix = overlap(p.x, w, area.x, area.w);
        let iy = overlap(p.y, h, area.y, area.h);
        if u64::from(ix) * u64::from(iy) * 2 >= u64::from(w) * u64::from(h) {
            let x = p.x.clamp(area.x, area.x + (area.w - w) as i32);
            let y = p.y.clamp(area.y, area.y + (area.h - h) as i32);
            return Rect { x, y, w, h };
        }
    }
    let (w, h) = fit(size.0, size.1);
    Rect {
        x: area.x + ((area.w - w) / 2) as i32,
        y: area.y + ((area.h - h) / 2) as i32,
        w,
        h,
    }
}

fn overlap(a: i32, alen: u32, b: i32, blen: u32) -> u32 {
    let start = i64::from(a.max(b));
    let end = (i64::from(a) + i64::from(alen)).min(i64::from(b) + i64::from(blen));
    (end - start).max(0) as u32
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn garbage_gives_defaults() {
        assert_eq!(parse_system(Some("{nope")), SystemPrefs::default());
        assert_eq!(parse::<WindowPrefs>(Some("42")), WindowPrefs::default());
        assert_eq!(parse_hotkeys(None), Hotkeys::default());
        assert!(parse_places(Some("[1,2]")).is_empty());
    }

    #[test]
    fn missing_fields_keep_their_default() {
        let w: WindowPrefs = parse(Some(r#"{"hideOnBlur":true}"#));
        assert!(w.hide_on_blur && w.always_on_top);
        let s = parse_system(Some(r#"{"economy":true,"economyMinutes":7}"#));
        assert!(s.economy && s.autostart);
        assert_eq!(s.economy_minutes, 15, "only 5, 15, 30 or 60");
    }

    #[test]
    fn blank_shortcuts_are_cleaned() {
        let h = parse_hotkeys(Some(r#"{"global":"  ","capture":""}"#));
        assert_eq!(h.global, DEFAULT_HOTKEY);
        assert_eq!(h.capture, None);
    }

    #[test]
    fn tiny_or_unnamed_places_are_dropped() {
        let p = parse_places(Some(
            r#"{"":{"x":0,"y":0,"w":400,"h":400},"A":{"x":0,"y":0,"w":10,"h":400},"B":{"x":5,"y":6,"w":400,"h":500}}"#,
        ));
        assert_eq!(p.keys().collect::<Vec<_>>(), ["B"]);
    }

    #[test]
    fn places_are_capped() {
        let mut p = Places::new();
        let pl = Place {
            x: 0,
            y: 0,
            w: 400,
            h: 400,
        };
        for i in 0..20 {
            remember_place(&mut p, &format!("M{i:02}"), pl);
        }
        assert_eq!(p.len(), MAX_PLACES);
        assert!(p.contains_key("M19"), "the newest stays");
    }

    const AREA: Rect = Rect {
        x: 1920,
        y: 0,
        w: 1920,
        h: 1040,
    };

    #[test]
    fn saved_place_is_used_when_on_screen() {
        let saved = Place {
            x: 2000,
            y: 100,
            w: 440,
            h: 640,
        };
        assert_eq!(
            place_on(AREA, Some(saved), (440, 640)),
            Rect {
                x: 2000,
                y: 100,
                w: 440,
                h: 640
            }
        );
    }

    #[test]
    fn mostly_off_screen_place_is_centred() {
        let saved = Place {
            x: 3700,
            y: 900,
            w: 440,
            h: 640,
        };
        let r = place_on(AREA, Some(saved), (440, 640));
        assert_eq!((r.x, r.y), (1920 + 740, 200));
    }

    #[test]
    fn half_visible_place_is_pulled_inside_and_shrunk_to_fit() {
        let saved = Place {
            x: 3500,
            y: -100,
            w: 440,
            h: 2000,
        };
        let r = place_on(AREA, Some(saved), (440, 640));
        assert_eq!(r.h, 1040);
        assert_eq!(r.y, 0);
        assert_eq!(r.x, 1920 + 1920 - 440);
    }

    #[test]
    fn no_saved_place_centres() {
        let r = place_on(AREA, None, (440, 640));
        assert_eq!((r.x, r.y, r.w, r.h), (1920 + 740, 200, 440, 640));
    }
}
