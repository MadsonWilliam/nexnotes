//! Show/hide behaviour of the floating main window.

use tauri::{AppHandle, Manager, Runtime, WebviewWindow};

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

pub fn show<R: Runtime>(app: &AppHandle<R>) {
    if let Some(w) = main_window(app) {
        set_memory_low(&w, false);
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

pub fn hide<R: Runtime>(app: &AppHandle<R>) {
    if let Some(w) = main_window(app) {
        hide_window(&w);
    }
}

/// Hides and lets the WebView drop caches while nobody looks at it (D-020, M1).
pub fn hide_window<R: Runtime>(w: &WebviewWindow<R>) {
    let _ = w.hide();
    set_memory_low(w, true);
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
    let Some(w) = main_window(app) else { return };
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
