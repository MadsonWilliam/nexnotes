//! Global hotkey registered straight on the Win32 API.
//!
//! Why not `tauri-plugin-global-shortcut`: it maps keys by physical position
//! (`Code::Slash` -> `VK_OEM_2`). On a Brazilian ABNT2 keyboard that key types
//! `;`, while `/` lives on a different key (`VK_ABNT_C1`). We resolve the
//! *character* through the active keyboard layout, so "Alt+/" means the key
//! that types `/` on the user's keyboard. `VkKeyScanW` is NOT used: on ABNT2 it
//! answers AltGr+Q for "/". See D-014.

use std::fmt;
use std::sync::{Mutex, mpsc};

use windows_sys::Win32::System::Threading::GetCurrentThreadId;
use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
    GetKeyboardLayout, MAPVK_VK_TO_VSC, MOD_ALT, MOD_CONTROL, MOD_NOREPEAT, MOD_SHIFT, MOD_WIN,
    MapVirtualKeyExW, RegisterHotKey, ToUnicodeEx, UnregisterHotKey,
};
use windows_sys::Win32::UI::WindowsAndMessaging::{
    GetMessageW, MSG, PM_NOREMOVE, PeekMessageW, PostThreadMessageW, WM_APP, WM_HOTKEY,
};

/// Modifier flags, mirroring Win32 `MOD_*`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct Modifiers {
    pub alt: bool,
    pub ctrl: bool,
    pub shift: bool,
    pub win: bool,
}

/// A hotkey as the user writes it: modifiers plus the character typed.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct HotkeySpec {
    pub mods: Modifiers,
    pub key: char,
}

#[derive(Debug, PartialEq, Eq)]
pub enum HotkeyError {
    Empty,
    UnknownModifier(String),
    NoModifier,
    BadKey(String),
    KeyNotOnLayout(char),
    AlreadyInUse,
    /// The shortcut thread is not running (should not happen).
    Stopped,
}

impl fmt::Display for HotkeyError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Empty => write!(f, "atalho vazio"),
            Self::UnknownModifier(m) => write!(f, "modificador desconhecido: {m}"),
            Self::NoModifier => write!(f, "o atalho precisa de Alt, Ctrl ou Win"),
            Self::BadKey(k) => write!(f, "tecla inválida: {k}"),
            Self::KeyNotOnLayout(c) => write!(f, "a tecla '{c}' não existe no teclado atual"),
            Self::AlreadyInUse => write!(f, "o atalho já está em uso por outro programa"),
            Self::Stopped => write!(f, "o serviço de atalhos parou"),
        }
    }
}

/// Parses strings like "Alt+/", "Ctrl+Shift+N". The last part is a single character.
pub fn parse(spec: &str) -> Result<HotkeySpec, HotkeyError> {
    let spec = spec.trim();
    if spec.is_empty() {
        return Err(HotkeyError::Empty);
    }
    // The key itself may be '+', so split off the last part by hand.
    let (mods_part, key_part) = match spec.rfind('+') {
        Some(i) if i == spec.len() - 1 && i > 0 && spec[..i].ends_with('+') => {
            (&spec[..i - 1], "+")
        }
        Some(i) if i < spec.len() - 1 => (&spec[..i], &spec[i + 1..]),
        _ => ("", spec),
    };

    let mut mods = Modifiers::default();
    for m in mods_part
        .split('+')
        .map(str::trim)
        .filter(|m| !m.is_empty())
    {
        match m.to_ascii_lowercase().as_str() {
            "alt" => mods.alt = true,
            "ctrl" | "control" => mods.ctrl = true,
            "shift" => mods.shift = true,
            "win" | "super" | "meta" => mods.win = true,
            _ => return Err(HotkeyError::UnknownModifier(m.to_string())),
        }
    }
    if !(mods.alt || mods.ctrl || mods.win) {
        return Err(HotkeyError::NoModifier);
    }

    let key_part = key_part.trim();
    let mut chars = key_part.chars();
    let key = match (chars.next(), chars.next()) {
        (Some(c), None) => c.to_ascii_lowercase(),
        _ => return Err(HotkeyError::BadKey(key_part.to_string())),
    };
    Ok(HotkeySpec { mods, key })
}

/// Win32 modifier mask for a spec, plus any extra modifier the layout needs to
/// type the character (bit flags: 1 shift, 2 ctrl, 4 alt; `find_key` only yields 0 or 1).
pub fn win32_modifiers(mods: Modifiers, layout_shift_state: u8) -> u32 {
    let mut m = MOD_NOREPEAT;
    if mods.alt || layout_shift_state & 4 != 0 {
        m |= MOD_ALT;
    }
    if mods.ctrl || layout_shift_state & 2 != 0 {
        m |= MOD_CONTROL;
    }
    if mods.shift || layout_shift_state & 1 != 0 {
        m |= MOD_SHIFT;
    }
    if mods.win {
        m |= MOD_WIN;
    }
    m
}

/// Virtual keys never used as the hotkey's main key: modifiers and the numpad
/// (the numpad "/" must not win over the main "/" key).
fn is_candidate_vk(vk: u32) -> bool {
    !matches!(vk, 0x10..=0x12 | 0x5B..=0x5D | 0x60..=0x6F | 0xA0..=0xA5)
}

/// Finds the key that types `unit` with no modifier, or else with Shift only.
/// AltGr (Ctrl+Alt) combinations are never chosen: on ABNT2 "/" is also
/// AltGr+Q, and grabbing Ctrl+Alt+Q would steal that typing. `types(vk, shift)`
/// returns the UTF-16 unit the key produces, so the search is testable.
pub fn find_key<F>(unit: u16, types: F) -> Option<(u32, u8)>
where
    F: Fn(u32, bool) -> Option<u16>,
{
    for shift in [false, true] {
        for vk in (1u32..=0xFE).filter(|&vk| is_candidate_vk(vk)) {
            if types(vk, shift) == Some(unit) {
                return Some((vk, u8::from(shift)));
            }
        }
    }
    None
}

/// The physical combination Windows would register (virtual key, MOD_* mask):
/// two texts like "Alt+?" and "Alt+Shift+/" can be the same keys (review M3-9).
pub fn physical(spec: HotkeySpec) -> Result<(u32, u32), HotkeyError> {
    let (vk, shift_state) = resolve_key(spec.key)?;
    Ok((vk, win32_modifiers(spec.mods, shift_state)))
}

/// Resolves the character to (virtual key, shift state) on the active layout.
fn resolve_key(key: char) -> Result<(u32, u8), HotkeyError> {
    let mut buf = [0u16; 2];
    let units = key.encode_utf16(&mut buf);
    if units.len() != 1 {
        return Err(HotkeyError::KeyNotOnLayout(key));
    }
    // SAFETY: plain Win32 calls; buffers outlive the calls. Flag 0x4 keeps the
    // keyboard (dead key) state untouched (Windows 10 1607+).
    let hkl = unsafe { GetKeyboardLayout(0) };
    let types = |vk: u32, shift: bool| -> Option<u16> {
        let scan = unsafe { MapVirtualKeyExW(vk, MAPVK_VK_TO_VSC, hkl) };
        if scan == 0 {
            return None;
        }
        let mut state = [0u8; 256];
        if shift {
            state[0x10] = 0x80;
        }
        let mut out = [0u16; 8];
        let n = unsafe { ToUnicodeEx(vk, scan, state.as_ptr(), out.as_mut_ptr(), 8, 0x4, hkl) };
        (n == 1).then_some(out[0])
    };
    find_key(units[0], types).ok_or(HotkeyError::KeyNotOnLayout(key))
}

/// Which global shortcut fired. The value is the Win32 hotkey id.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Slot {
    /// Show/hide the window (Alt + / by default).
    Main = 1,
    /// Quick capture: show the window on a new note (M3, off by default).
    Capture = 2,
}

impl Slot {
    fn from_id(id: usize) -> Option<Self> {
        match id {
            1 => Some(Self::Main),
            2 => Some(Self::Capture),
            _ => None,
        }
    }
}

struct Request {
    slot: Slot,
    spec: Option<HotkeySpec>,
    reply: mpsc::Sender<Result<(), HotkeyError>>,
}

/// Owns the global shortcuts on one dedicated thread. The thread blocks in
/// `GetMessageW` (no polling, ~0 % CPU) and is woken by a posted message to
/// change a shortcut, so a new shortcut works at once, without restarting.
pub struct Service {
    thread_id: u32,
    tx: mpsc::Sender<Request>,
    lock: Mutex<()>,
}

const WM_CHANGE: u32 = WM_APP + 1;

fn register(slot: Slot, spec: HotkeySpec) -> Result<(), HotkeyError> {
    let (vk, shift_state) = resolve_key(spec.key)?;
    let mods = win32_modifiers(spec.mods, shift_state);
    // SAFETY: a null HWND binds the hotkey to this thread's message queue.
    let ok = unsafe { RegisterHotKey(std::ptr::null_mut(), slot as i32, mods, vk) };
    if ok == 0 {
        Err(HotkeyError::AlreadyInUse)
    } else {
        Ok(())
    }
}

fn unregister(slot: Slot) {
    // SAFETY: unregistering an id this thread may or may not hold is harmless.
    unsafe { UnregisterHotKey(std::ptr::null_mut(), slot as i32) };
}

impl Service {
    /// Starts the thread; `on_press` runs on it for every press.
    pub fn start<F>(on_press: F) -> std::io::Result<Self>
    where
        F: Fn(Slot) + Send + 'static,
    {
        let (tx, rx) = mpsc::channel::<Request>();
        let (ready_tx, ready_rx) = mpsc::channel();
        std::thread::Builder::new()
            .name("nexnotes-hotkey".into())
            .spawn(move || {
                // SAFETY: plain Win32 calls on this thread. PeekMessageW creates the
                // message queue before anyone posts to it.
                let mut msg: MSG = unsafe { std::mem::zeroed() };
                unsafe { PeekMessageW(&mut msg, std::ptr::null_mut(), 0, 0, PM_NOREMOVE) };
                let _ = ready_tx.send(unsafe { GetCurrentThreadId() });
                let mut current: [Option<HotkeySpec>; 3] = [None; 3];
                loop {
                    let r = unsafe { GetMessageW(&mut msg, std::ptr::null_mut(), 0, 0) };
                    if r <= 0 {
                        break; // WM_QUIT or error
                    }
                    if msg.message == WM_HOTKEY {
                        if let Some(slot) = Slot::from_id(msg.wParam) {
                            on_press(slot);
                        }
                    } else if msg.message == WM_CHANGE {
                        while let Ok(req) = rx.try_recv() {
                            let i = req.slot as usize;
                            let old = current[i];
                            unregister(req.slot);
                            let result = match req.spec {
                                None => Ok(()),
                                Some(spec) => register(req.slot, spec),
                            };
                            if result.is_ok() {
                                current[i] = req.spec;
                            } else if let Some(o) = old {
                                // The new one failed: keep the shortcut that worked.
                                let _ = register(req.slot, o);
                            }
                            let _ = req.reply.send(result);
                        }
                    }
                }
            })?;
        let thread_id = ready_rx
            .recv()
            .map_err(|_| std::io::Error::other("hotkey thread did not start"))?;
        Ok(Self {
            thread_id,
            tx,
            lock: Mutex::new(()),
        })
    }

    /// Sets (or with `None` removes) one shortcut. On failure the previous
    /// shortcut of that slot stays registered.
    pub fn set(&self, slot: Slot, spec: Option<HotkeySpec>) -> Result<(), HotkeyError> {
        let _one_at_a_time = self.lock.lock().unwrap_or_else(|e| e.into_inner());
        let (reply, answer) = mpsc::channel();
        self.tx
            .send(Request { slot, spec, reply })
            .map_err(|_| HotkeyError::Stopped)?;
        // SAFETY: posting to a thread id we own; fails only if the thread is gone.
        let posted = unsafe { PostThreadMessageW(self.thread_id, WM_CHANGE, 0, 0) };
        if posted == 0 {
            return Err(HotkeyError::Stopped);
        }
        answer.recv().unwrap_or(Err(HotkeyError::Stopped))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn alt() -> Modifiers {
        Modifiers {
            alt: true,
            ..Default::default()
        }
    }

    #[test]
    fn parses_default_shortcut() {
        assert_eq!(
            parse("Alt+/"),
            Ok(HotkeySpec {
                mods: alt(),
                key: '/'
            })
        );
    }

    #[test]
    fn parses_case_and_spaces() {
        let s = parse(" ctrl + Shift + N ").unwrap();
        assert!(s.mods.ctrl && s.mods.shift && !s.mods.alt);
        assert_eq!(s.key, 'n');
    }

    #[test]
    fn parses_plus_as_key() {
        assert_eq!(
            parse("Alt++"),
            Ok(HotkeySpec {
                mods: alt(),
                key: '+'
            })
        );
    }

    #[test]
    fn rejects_without_modifier() {
        assert_eq!(parse("/"), Err(HotkeyError::NoModifier));
        assert_eq!(parse("Shift+/"), Err(HotkeyError::NoModifier));
    }

    #[test]
    fn rejects_bad_input() {
        assert_eq!(parse(""), Err(HotkeyError::Empty));
        assert_eq!(
            parse("Hyper+/"),
            Err(HotkeyError::UnknownModifier("Hyper".into()))
        );
        assert_eq!(parse("Alt+F12x"), Err(HotkeyError::BadKey("F12x".into())));
    }

    /// Fake ABNT2: "/" on VK_ABNT_C1 (0xC1) unshifted and on the numpad (0x6F);
    /// ";" on VK_OEM_2 (0xBF). AltGr+Q is not modelled because `find_key` never
    /// asks for AltGr; the real-keyboard check is in scripts/measure.ps1.
    fn abnt2(vk: u32, shift: bool) -> Option<u16> {
        let c = match (vk, shift) {
            (0x6F, _) => '/',
            (0xC1, false) => '/',
            (0xC1, true) => '?',
            (0xBF, false) => ';',
            (0xBF, true) => ':',
            (0x51, false) => 'q',
            (0x37, true) => '&',
            _ => return None,
        };
        Some(c as u16)
    }

    /// Fake German: "/" is Shift+7.
    fn german(vk: u32, shift: bool) -> Option<u16> {
        match (vk, shift) {
            (0x37, false) => Some('7' as u16),
            (0x37, true) => Some('/' as u16),
            (0x6F, _) => Some('/' as u16),
            _ => None,
        }
    }

    #[test]
    fn abnt2_slash_is_the_key_next_to_right_shift() {
        // Regression: VkKeyScanW answered AltGr+Q, so Alt+/ became Ctrl+Alt+Q.
        assert_eq!(find_key('/' as u16, abnt2), Some((0xC1, 0)));
    }

    #[test]
    fn numpad_and_shifted_keys_lose_to_the_plain_key() {
        assert_eq!(find_key('/' as u16, german), Some((0x37, 1)));
        assert_eq!(find_key('?' as u16, abnt2), Some((0xC1, 1)));
    }

    #[test]
    fn missing_character_is_not_found() {
        assert_eq!(find_key('ç' as u16, abnt2), None);
    }

    #[test]
    fn layout_shift_is_added() {
        // German layout types '/' with Shift+7: Alt+/ must become Alt+Shift+7.
        let m = win32_modifiers(alt(), 1);
        assert_eq!(m, MOD_NOREPEAT | MOD_ALT | MOD_SHIFT);
        assert_eq!(win32_modifiers(alt(), 0), MOD_NOREPEAT | MOD_ALT);
    }
}
