//! Runtime state around the window (M3): preferences in effect, global shortcuts,
//! actions waiting for the screen, and the economy-mode timer.
//!
//! Economy mode (D-011): after N minutes hidden, the screen is asked to save; only
//! after it answers "saved" is the window destroyed, which ends the WebView2
//! processes. The next show creates the window again from tauri.conf.json.

use std::path::PathBuf;
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, Runtime};

use crate::db::Db;
use crate::hotkey::{self, Slot};
use crate::prefs::{self, Hotkeys, Places, SystemPrefs, WindowPrefs};

pub const ACTION_EVENT: &str = "nexnotes://action";
pub const UNLOAD_EVENT: &str = "nexnotes://unload";
/// Dev/test override of the global shortcut (measurements while Raycast holds Alt + /).
pub const HOTKEY_ENV: &str = "NEXNOTES_HOTKEY";
/// Setting written when the welcome screen is finished.
pub const ONBOARDING: &str = "onboarding";
/// Tests only: economy mode after N seconds (ignored unless NEXNOTES_DATA_DIR is set).
pub const ECONOMY_TEST_ENV: &str = "NEXNOTES_ECONOMY_SECONDS";

/// What the screen needs to know about one global shortcut.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct HotkeyStatus {
    pub shortcut: String,
    /// Human message in pt-BR when the shortcut could not be registered.
    pub error: Option<String>,
}

pub fn hotkey_error_message(shortcut: &str, err: &hotkey::HotkeyError) -> String {
    match err {
        hotkey::HotkeyError::AlreadyInUse => format!(
            "O atalho {shortcut} já está sendo usado por outro programa (por exemplo, o Raycast). \
             Escolha outro em Configurações > Atalhos, ou troque o atalho no outro programa."
        ),
        other => format!("Não foi possível usar o atalho {shortcut}: {other}."),
    }
}

#[derive(Default)]
pub struct State {
    /// The welcome screen was never finished on this install (M5.1). Never in tests.
    pub first_run: bool,
    pub window: WindowPrefs,
    pub system: SystemPrefs,
    pub hotkeys: Hotkeys,
    pub places: Places,
    pub global: Option<HotkeyStatus>,
    pub capture: Option<HotkeyStatus>,
    /// Set by `NEXNOTES_HOTKEY`: wins over the saved shortcut.
    pub override_global: Option<String>,
    /// Action for the screen ("capture", "settings"), taken once.
    pub pending: Option<&'static str>,
    /// The window is being created (economy mode woke up).
    pub creating: bool,
    /// Economy mode called `destroy()`; the window is not gone yet.
    pub unloading: bool,
    /// A show arrived while unloading: build the window once it is gone.
    pub show_after_unload: bool,
    pub autostart_error: Option<String>,
}

/// One timer thread for economy mode. It sleeps on a condition variable
/// (no polling) until the deadline or until the deadline changes.
#[derive(Default)]
pub struct Timer {
    slot: Mutex<(u64, Option<Instant>)>,
    cv: Condvar,
}

impl Timer {
    /// Arms (or with `None` disarms) the timer; returns the new generation.
    pub fn set(&self, after: Option<Duration>) -> u64 {
        let mut s = self.slot.lock().unwrap_or_else(|e| e.into_inner());
        s.0 += 1;
        s.1 = after.map(|d| Instant::now() + d);
        self.cv.notify_all();
        s.0
    }

    pub fn generation(&self) -> u64 {
        self.slot.lock().unwrap_or_else(|e| e.into_inner()).0
    }

    /// Blocks until a deadline passes, then returns its generation (and disarms).
    pub fn wait(&self) -> u64 {
        let mut s = self.slot.lock().unwrap_or_else(|e| e.into_inner());
        loop {
            match s.1 {
                None => s = self.cv.wait(s).unwrap_or_else(|e| e.into_inner()),
                Some(at) => {
                    let now = Instant::now();
                    if now >= at {
                        s.1 = None;
                        return s.0;
                    }
                    s = self
                        .cv
                        .wait_timeout(s, at - now)
                        .unwrap_or_else(|e| e.into_inner())
                        .0;
                }
            }
        }
    }
}

pub struct Shell {
    pub state: Mutex<State>,
    pub timer: Arc<Timer>,
    hotkeys: Mutex<Option<hotkey::Service>>,
    data_dir: Option<PathBuf>,
    /// True when NEXNOTES_DATA_DIR points elsewhere (tests): never touch the Run key.
    test_data: bool,
    /// Tests only (with a test data folder): economy mode on, after this many seconds.
    economy_test_seconds: Option<u64>,
}

pub fn shell<R: Runtime>(app: &AppHandle<R>) -> tauri::State<'_, Shell> {
    app.state::<Shell>()
}

impl Shell {
    pub fn new(db: Option<&Db>, data_dir: Option<PathBuf>, test_data: bool) -> Self {
        let state = State {
            first_run: !test_data
                && db.is_some_and(|d| {
                    crate::db::settings::get(d, ONBOARDING)
                        .ok()
                        .flatten()
                        .is_none()
                }),
            window: prefs::load_window(db),
            system: prefs::load_system(db),
            hotkeys: prefs::load_hotkeys(db),
            places: prefs::load_places(db),
            override_global: std::env::var(HOTKEY_ENV)
                .ok()
                .map(|v| v.trim().to_string())
                .filter(|v| !v.is_empty()),
            ..Default::default()
        };
        let economy_test_seconds = test_data
            .then(|| {
                std::env::var(ECONOMY_TEST_ENV)
                    .ok()?
                    .trim()
                    .parse::<u64>()
                    .ok()
            })
            .flatten()
            .filter(|s| (1..=3600).contains(s));
        Shell {
            state: Mutex::new(state),
            timer: Arc::new(Timer::default()),
            hotkeys: Mutex::new(None),
            data_dir,
            test_data,
            economy_test_seconds,
        }
    }

    pub fn lock(&self) -> std::sync::MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn data_dir(&self) -> Option<&PathBuf> {
        self.data_dir.as_ref()
    }

    /// The global shortcut in effect (override first).
    pub fn global_shortcut(&self) -> String {
        let s = self.lock();
        s.override_global
            .clone()
            .unwrap_or_else(|| s.hotkeys.global.clone())
    }

    pub fn set_service(&self, service: hotkey::Service) {
        *self.hotkeys.lock().unwrap_or_else(|e| e.into_inner()) = Some(service);
    }

    /// Registers one slot; `None` removes it.
    pub fn register(&self, slot: Slot, shortcut: Option<&str>) -> Result<(), String> {
        let guard = self.hotkeys.lock().unwrap_or_else(|e| e.into_inner());
        let Some(service) = guard.as_ref() else {
            return Err("o serviço de atalhos não iniciou".into());
        };
        let spec = match shortcut {
            Some(s) => Some(hotkey::parse(s).map_err(|e| hotkey_error_message(s, &e))?),
            None => None,
        };
        service
            .set(slot, spec)
            .map_err(|e| hotkey_error_message(shortcut.unwrap_or(""), &e))
    }

    /// Start with Windows, kept in step with the preference. Never in tests
    /// (temporary data folder) nor in debug builds: the key would point at a
    /// build folder.
    pub fn sync_autostart(&self) {
        if self.test_data || cfg!(debug_assertions) {
            return;
        }
        let on = self.lock().system.autostart;
        let result = std::env::current_exe()
            .map_err(|e| e.to_string())
            .and_then(|exe| crate::autostart::sync(on, &exe));
        self.lock().autostart_error = result.err();
    }

    /// Queues an action for the screen and tells it (if it is listening).
    pub fn request_action<R: Runtime>(&self, app: &AppHandle<R>, action: &'static str) {
        self.lock().pending = Some(action);
        let _ = app.emit_to(crate::window::MAIN, ACTION_EVENT, action);
    }

    pub fn take_action(&self) -> Option<&'static str> {
        self.lock().pending.take()
    }

    /// Hidden: arm economy mode if on. Shown: disarm.
    pub fn arm_economy(&self, hidden: bool) -> u64 {
        let s = self.lock();
        let after = if let Some(secs) = self.economy_test_seconds {
            hidden.then(|| Duration::from_secs(secs))
        } else {
            (hidden && s.system.economy)
                .then(|| Duration::from_secs(u64::from(s.system.economy_minutes) * 60))
        };
        drop(s);
        self.timer.set(after)
    }
}

/// The economy-mode thread: when the timer fires and the window is still
/// hidden, asks the screen to save before closing (it answers `unload_ready`).
pub fn spawn_economy_thread<R: Runtime>(app: AppHandle<R>) {
    let timer = shell(&app).timer.clone();
    let _ = std::thread::Builder::new()
        .name("nexnotes-economy".into())
        .spawn(move || {
            loop {
                let generation = timer.wait();
                let Some(w) = app.get_webview_window(crate::window::MAIN) else {
                    continue;
                };
                if w.is_visible().unwrap_or(true) {
                    continue;
                }
                let _ = app.emit_to(crate::window::MAIN, UNLOAD_EVENT, generation);
            }
        });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn timer_fires_after_the_deadline_and_a_new_set_supersedes_the_old() {
        let t = Arc::new(Timer::default());
        let g1 = t.set(Some(Duration::from_secs(3600)));
        let g2 = t.set(Some(Duration::from_millis(30)));
        assert!(g2 > g1);
        let t2 = t.clone();
        let fired = std::thread::spawn(move || t2.wait());
        assert_eq!(
            fired.join().unwrap(),
            g2,
            "the hour-long deadline was replaced"
        );
    }

    #[test]
    fn disarmed_timer_does_not_fire() {
        let t = Arc::new(Timer::default());
        t.set(Some(Duration::from_millis(20)));
        let g = t.set(None);
        let t2 = t.clone();
        let h = std::thread::spawn(move || t2.wait());
        std::thread::sleep(Duration::from_millis(80));
        assert!(!h.is_finished(), "nothing armed: still waiting");
        let g2 = t.set(Some(Duration::from_millis(1)));
        assert!(g2 > g);
        assert_eq!(h.join().unwrap(), g2);
    }

    #[test]
    fn welcome_only_on_a_real_first_start() {
        let (_d, db) = crate::db::test_util::fresh();
        assert!(Shell::new(Some(&db), None, false).lock().first_run);
        assert!(
            !Shell::new(Some(&db), None, true).lock().first_run,
            "never in tests"
        );
        assert!(
            !Shell::new(None, None, false).lock().first_run,
            "no database: no welcome"
        );
        crate::db::settings::set(&db, ONBOARDING, r#"{"done":true,"version":1}"#).unwrap();
        assert!(!Shell::new(Some(&db), None, false).lock().first_run);
    }

    #[test]
    fn in_use_message_is_human() {
        let msg = hotkey_error_message("Alt+/", &hotkey::HotkeyError::AlreadyInUse);
        assert!(msg.contains("Alt+/") && msg.contains("outro programa"));
    }
}
