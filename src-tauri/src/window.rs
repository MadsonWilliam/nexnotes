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
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

pub fn hide<R: Runtime>(app: &AppHandle<R>) {
    if let Some(w) = main_window(app) {
        let _ = w.hide();
    }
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
