//! Show/hide behaviour of the floating main window.

use tauri::{
    AppHandle, Manager, PhysicalPosition, PhysicalSize, Runtime, WebviewWindow,
    WebviewWindowBuilder,
};

use crate::prefs::{self, Place, Rect};
use crate::shell::shell;

pub const MAIN: &str = "main";

#[derive(Debug, PartialEq, Eq)]
pub enum Toggle {
    Show,
    Hide,
}

/// The hotkey hides only when the window is both visible and focused.
/// Visible but behind another app (lost focus) means "bring it back", not "hide".
pub fn decide(visible: bool, focused: bool) -> Toggle {
    if visible && focused {
        Toggle::Hide
    } else {
        Toggle::Show
    }
}

fn main_window<R: Runtime>(app: &AppHandle<R>) -> Option<WebviewWindow<R>> {
    app.get_webview_window(MAIN)
}

/// Default size from tauri.conf.json, in physical pixels for `scale`.
fn default_size<R: Runtime>(app: &AppHandle<R>, scale: f64) -> (u32, u32) {
    let c = app.config().app.windows.first();
    let (w, h) = c.map(|c| (c.width, c.height)).unwrap_or((440.0, 640.0));
    ((w * scale).round() as u32, (h * scale).round() as u32)
}

/// Puts the window on the monitor under the mouse: where it was last time on
/// that monitor, or centred there (BLUEPRINT, section 2).
fn place_for_cursor<R: Runtime>(app: &AppHandle<R>, w: &WebviewWindow<R>) {
    let Ok(cursor) = w.cursor_position() else {
        return;
    };
    let monitor = w
        .monitor_from_point(cursor.x, cursor.y)
        .ok()
        .flatten()
        .or_else(|| w.current_monitor().ok().flatten());
    let Some(m) = monitor else { return };
    let name = m.name().cloned().unwrap_or_default();
    let area = m.work_area();
    let area = Rect {
        x: area.position.x,
        y: area.position.y,
        w: area.size.width,
        h: area.size.height,
    };
    // Already on this monitor and visible: leave it where the user put it.
    if w.is_visible().unwrap_or(false)
        && w.current_monitor()
            .ok()
            .flatten()
            .and_then(|c| c.name().cloned())
            .as_deref()
            == Some(name.as_str())
    {
        return;
    }
    let saved = shell(app).lock().places.get(&name).copied();
    let r = prefs::place_on(area, saved, default_size(app, m.scale_factor()));
    // Position first: moving onto a monitor with another DPI rescales the window,
    // so the size is set once it is already there (review M3-1).
    let _ = w.set_position(PhysicalPosition::new(r.x, r.y));
    let _ = w.set_size(PhysicalSize::new(r.w, r.h));
}

/// Remembers where the window is on its monitor (saved on hide, never polled).
fn remember_place<R: Runtime>(app: &AppHandle<R>, w: &WebviewWindow<R>) {
    let (Ok(pos), Ok(size), Ok(Some(m))) =
        // Inner size: the same measure `set_size` restores.
        (w.outer_position(), w.inner_size(), w.current_monitor())
    else {
        return;
    };
    let Some(name) = m.name().cloned() else {
        return;
    };
    let place = Place {
        x: pos.x,
        y: pos.y,
        w: size.width,
        h: size.height,
    };
    let sh = shell(app);
    let places = {
        let mut s = sh.lock();
        if s.places.get(&name) == Some(&place) {
            return;
        }
        prefs::remember_place(&mut s.places, &name, place);
        s.places.clone()
    };
    // Off the UI thread entirely, `get()` included: during a restore the storage
    // is closed for a moment and the window must not freeze (review M4-R3).
    let app = app.clone();
    std::thread::spawn(move || {
        if let Ok(db) = app.state::<crate::commands::Storage>().get() {
            let _ = prefs::save_places(&db, &places);
        }
    });
}

fn reveal<R: Runtime>(app: &AppHandle<R>, w: &WebviewWindow<R>) {
    shell(app).arm_economy(false);
    crate::updater::maybe_check(app);
    set_memory_low(w, false);
    place_for_cursor(app, w);
    let _ = w.unminimize();
    let _ = w.show();
    let _ = w.set_focus();
}

pub fn show<R: Runtime>(app: &AppHandle<R>) {
    {
        // `destroy()` finishes later: wait for the Destroyed event, then build (review M3-4).
        let sh = shell(app);
        let mut s = sh.lock();
        if s.unloading {
            s.show_after_unload = true;
            return;
        }
    }
    match main_window(app) {
        Some(w) => reveal(app, &w),
        None => create_then_show(app),
    }
}

/// Economy mode closed the window: build it again from tauri.conf.json.
/// Off the UI thread: the Tauri docs warn that building a window deadlocks on
/// Windows inside synchronous handlers.
fn create_then_show<R: Runtime>(app: &AppHandle<R>) {
    let sh = shell(app);
    {
        let mut s = sh.lock();
        if s.creating {
            return;
        }
        s.creating = true;
    }
    let app = app.clone();
    std::thread::spawn(move || {
        let config = app.config().app.windows.first().cloned();
        let built = config.and_then(|c| {
            WebviewWindowBuilder::from_config(&app, &c)
                .ok()?
                .build()
                .ok()
        });
        {
            let sh = shell(&app);
            let mut s = sh.lock();
            s.creating = false;
            if built.is_none() {
                s.pending = None; // nothing will take it: don't run it on some later open
            }
        }
        if let Some(w) = built {
            apply_window_prefs(&app, &w);
            let h = app.clone();
            let _ = app.run_on_main_thread(move || {
                if let Some(w) = main_window(&h) {
                    reveal(&h, &w);
                }
            });
        }
    });
}

pub fn hide<R: Runtime>(app: &AppHandle<R>) {
    if let Some(w) = main_window(app) {
        hide_window(&w);
    }
}

/// Hides and lets the WebView drop caches while nobody looks at it (D-020, M1).
pub fn hide_window<R: Runtime>(w: &WebviewWindow<R>) {
    let app = w.app_handle();
    if w.is_visible().unwrap_or(false) {
        remember_place(app, w);
    }
    let _ = w.hide();
    set_memory_low(w, true);
    shell(app).arm_economy(true);
    crate::data::maybe_daily(app);
}

/// Economy mode: the screen confirmed its save; close the window for real
/// (its WebView2 processes exit). Only if it is still hidden and nothing
/// re-armed the timer since the request (`generation`).
pub fn unload<R: Runtime>(app: &AppHandle<R>, generation: u64) {
    let Some(w) = main_window(app) else { return };
    if w.is_visible().unwrap_or(true) || shell(app).timer.generation() != generation {
        return;
    }
    shell(app).lock().unloading = true;
    if w.destroy().is_err() {
        shell(app).lock().unloading = false;
    }
}

/// The main window is really gone (economy mode): show it again if asked meanwhile.
pub fn on_destroyed<R: Runtime>(app: &AppHandle<R>) {
    let again = {
        let sh = shell(app);
        let mut s = sh.lock();
        s.unloading = false;
        std::mem::take(&mut s.show_after_unload)
    };
    if again {
        show(app);
    }
}

/// Preferences that live on the native window.
pub fn apply_window_prefs<R: Runtime>(app: &AppHandle<R>, w: &WebviewWindow<R>) {
    let on_top = shell(app).lock().window.always_on_top;
    let _ = w.set_always_on_top(on_top);
}

/// WebView2 memory target: Low while hidden, Normal while shown.
/// Microsoft's API for exactly this case (ICoreWebView2_19::SetMemoryUsageTargetLevel).
/// Best effort: older WebView2 runtimes without the interface are left as they are.
pub fn set_memory_low<R: Runtime>(w: &WebviewWindow<R>, low: bool) {
    let _ = w.with_webview(move |pw| {
        use webview2_com::Microsoft::Web::WebView2::Win32::{
            COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW,
            COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL, ICoreWebView2_19,
        };
        use windows_core::Interface;
        let level = if low {
            COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW
        } else {
            COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL
        };
        // SAFETY: COM calls on the WebView2 objects Tauri hands us, on its UI thread.
        unsafe {
            if let Ok(core) = pw.controller().CoreWebView2()
                && let Ok(core19) = core.cast::<ICoreWebView2_19>()
            {
                let _ = core19.SetMemoryUsageTargetLevel(level);
            }
        }
    });
}

pub fn toggle<R: Runtime>(app: &AppHandle<R>) {
    if shell(app).lock().unloading {
        show(app);
        return;
    }
    let Some(w) = main_window(app) else {
        show(app);
        return;
    };
    let visible = w.is_visible().unwrap_or(false);
    let focused = w.is_focused().unwrap_or(false);
    match decide(visible, focused) {
        Toggle::Show => show(app),
        Toggle::Hide => hide(app),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hides_only_when_visible_and_focused() {
        assert_eq!(decide(true, true), Toggle::Hide);
        assert_eq!(decide(true, false), Toggle::Show);
        assert_eq!(decide(false, false), Toggle::Show);
        assert_eq!(decide(false, true), Toggle::Show);
    }
}
