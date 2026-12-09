//! "Iniciar com o Windows": one value in the user's `Run` key
//! (HKCU\Software\Microsoft\Windows\CurrentVersion\Run; learn.microsoft.com,
//! "Run and RunOnce Registry Keys"). No plugin: three Win32 calls.

use windows_sys::Win32::Foundation::{
    ERROR_FILE_NOT_FOUND, ERROR_MORE_DATA, ERROR_SUCCESS, ERROR_UNSUPPORTED_TYPE,
};
use windows_sys::Win32::System::Registry::{
    HKEY, HKEY_CURRENT_USER, KEY_QUERY_VALUE, KEY_SET_VALUE, REG_SZ, RRF_RT_REG_SZ, RegCloseKey,
    RegDeleteValueW, RegGetValueW, RegOpenKeyExW, RegSetValueExW,
};

const RUN_KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
const VALUE_NAME: &str = "NexNotes";
/// Started by Windows: stay hidden (the window is hidden at start anyway).
pub const ARG: &str = "--autostart";
/// Microsoft: the command line must be at most 260 characters.
const MAX_COMMAND: usize = 260;

fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

/// The command line stored in the key: the path always quoted (it may have spaces).
pub fn command_line(exe: &std::path::Path) -> Option<String> {
    let path = exe.to_str()?;
    if path.contains('"') {
        return None;
    }
    let cmd = format!("\"{path}\" {ARG}");
    (cmd.chars().count() <= MAX_COMMAND).then_some(cmd)
}

struct Key(HKEY);
impl Drop for Key {
    fn drop(&mut self) {
        // SAFETY: closing a key this struct opened.
        unsafe { RegCloseKey(self.0) };
    }
}

fn open(access: u32) -> Result<Key, String> {
    let mut h: HKEY = std::ptr::null_mut();
    // SAFETY: valid null-terminated strings and an out pointer that outlives the call.
    let r = unsafe { RegOpenKeyExW(HKEY_CURRENT_USER, wide(RUN_KEY).as_ptr(), 0, access, &mut h) };
    if r == ERROR_SUCCESS {
        Ok(Key(h))
    } else {
        Err(format!(
            "não foi possível abrir a chave de inicialização (erro {r})"
        ))
    }
}

/// The current value, if any.
pub fn current() -> Result<Option<String>, String> {
    let key = open(KEY_QUERY_VALUE)?;
    let name = wide(VALUE_NAME);
    let mut buf = vec![0u16; 1024];
    let mut bytes = (buf.len() * 2) as u32;
    // SAFETY: buffer and size describe the same memory.
    let r = unsafe {
        RegGetValueW(
            key.0,
            std::ptr::null(),
            name.as_ptr(),
            RRF_RT_REG_SZ,
            std::ptr::null_mut(),
            buf.as_mut_ptr().cast(),
            &mut bytes,
        )
    };
    match r {
        ERROR_SUCCESS => {
            let len = (bytes as usize / 2).saturating_sub(1);
            Ok(Some(String::from_utf16_lossy(&buf[..len])))
        }
        ERROR_FILE_NOT_FOUND => Ok(None),
        // Another type or a value too long: not ours as it should be, so `sync`
        // overwrites it instead of failing forever (review M3-8).
        ERROR_MORE_DATA | ERROR_UNSUPPORTED_TYPE => Ok(Some(String::new())),
        e => Err(format!(
            "não foi possível ler a chave de inicialização (erro {e})"
        )),
    }
}

/// Makes the key match `on`, touching it only when something differs.
pub fn sync(on: bool, exe: &std::path::Path) -> Result<(), String> {
    let want = if on {
        Some(command_line(exe).ok_or("o caminho do programa não cabe na chave de inicialização")?)
    } else {
        None
    };
    if current()? == want {
        return Ok(());
    }
    let key = open(KEY_SET_VALUE)?;
    let name = wide(VALUE_NAME);
    let r = match want {
        Some(cmd) => {
            let data = wide(&cmd);
            // SAFETY: data is a null-terminated UTF-16 string; size in bytes includes the null.
            unsafe {
                RegSetValueExW(
                    key.0,
                    name.as_ptr(),
                    0,
                    REG_SZ,
                    data.as_ptr().cast(),
                    (data.len() * 2) as u32,
                )
            }
        }
        // SAFETY: deleting a named value of a key we opened.
        None => match unsafe { RegDeleteValueW(key.0, name.as_ptr()) } {
            ERROR_FILE_NOT_FOUND => ERROR_SUCCESS,
            other => other,
        },
    };
    if r == ERROR_SUCCESS {
        Ok(())
    } else {
        Err(format!(
            "não foi possível gravar a chave de inicialização (erro {r})"
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;

    #[test]
    fn path_with_spaces_is_quoted() {
        assert_eq!(
            command_line(Path::new(
                r"C:\Users\Ana Maria\AppData\Local\NexNotes\nexnotes.exe"
            ))
            .unwrap(),
            r#""C:\Users\Ana Maria\AppData\Local\NexNotes\nexnotes.exe" --autostart"#
        );
    }

    #[test]
    fn too_long_or_odd_paths_are_refused() {
        let long = format!(r"C:\{}\nexnotes.exe", "a".repeat(260));
        assert!(command_line(Path::new(&long)).is_none());
        assert!(command_line(Path::new(r#"C:\a"b\nexnotes.exe"#)).is_none());
    }
}
