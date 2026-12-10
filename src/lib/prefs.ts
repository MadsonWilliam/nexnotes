import { invoke } from "@tauri-apps/api/core";
import { DEFAULT_KEYMAP, sanitizeKeymap, type Keymap } from "./keymap";

/** Preferences the Rust side applies (window, start with Windows, global shortcuts). */
export type Hotkeys = { global: string; capture: string | null };
export type WindowPrefs = { alwaysOnTop: boolean; hideOnBlur: boolean };
export type SystemPrefs = { autostart: boolean; economy: boolean; economyMinutes: number; updateCheck: boolean };
export type HotkeyStatus = { shortcut: string; error: string | null };

export type NativePrefs = {
  /** First start on this install: show the welcome screen (never in tests). */
  firstRun: boolean;
  hotkeys: Hotkeys;
  window: WindowPrefs;
  system: SystemPrefs;
  global: HotkeyStatus | null;
  capture: HotkeyStatus | null;
  /** Set by NEXNOTES_HOTKEY (tests): the global shortcut cannot be changed here. */
  overrideGlobal: string | null;
  autostartError: string | null;
};

export const ECONOMY_MINUTES = [5, 15, 30, 60] as const;

/** Preferences only the screen uses. */
export type EditorPrefs = { spellcheck: boolean; codeLineNumbers: boolean; codeWrap: boolean };
export const DEFAULT_EDITOR: EditorPrefs = { spellcheck: true, codeLineNumbers: false, codeWrap: false };

export function sanitizeEditor(raw: unknown): EditorPrefs {
  const r = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const b = (k: keyof EditorPrefs) => (typeof r[k] === "boolean" ? (r[k] as boolean) : DEFAULT_EDITOR[k]);
  return { spellcheck: b("spellcheck"), codeLineNumbers: b("codeLineNumbers"), codeWrap: b("codeWrap") };
}

export type PrefsApi = {
  native(): Promise<NativePrefs>;
  setHotkeys(h: Hotkeys): Promise<NativePrefs>;
  setWindow(w: WindowPrefs): Promise<NativePrefs>;
  setSystem(s: SystemPrefs): Promise<NativePrefs>;
  loadEditor(): Promise<EditorPrefs>;
  saveEditor(e: EditorPrefs): Promise<void>;
  loadKeymap(): Promise<Keymap>;
  saveKeymap(k: Keymap): Promise<void>;
  openDataDir(): Promise<void>;
  finishOnboarding(): Promise<NativePrefs>;
};

async function readSetting<T>(name: string, sanitize: (raw: unknown) => T, fallback: T): Promise<T> {
  const raw = await invoke<string | null>("setting_get", { name });
  if (!raw) return fallback;
  try {
    return sanitize(JSON.parse(raw));
  } catch {
    return fallback;
  }
}

export const prefsApi: PrefsApi = {
  native: () => invoke<NativePrefs>("prefs_get"),
  setHotkeys: (hotkeys) => invoke<NativePrefs>("prefs_set_hotkeys", { hotkeys }),
  setWindow: (window) => invoke<NativePrefs>("prefs_set_window", { window }),
  setSystem: (system) => invoke<NativePrefs>("prefs_set_system", { system }),
  loadEditor: () => readSetting("editor", sanitizeEditor, DEFAULT_EDITOR),
  saveEditor: (e) => invoke("setting_set", { name: "editor", value: JSON.stringify(e) }),
  loadKeymap: () => readSetting("shortcuts", sanitizeKeymap, DEFAULT_KEYMAP),
  saveKeymap: (k) => invoke("setting_set", { name: "shortcuts", value: JSON.stringify(k) }),
  openDataDir: () => invoke("open_data_dir"),
  finishOnboarding: () => invoke<NativePrefs>("onboarding_done"),
};

/** Economy mode and the tray talk to the screen through these events. */
export const ACTION_EVENT = "nexnotes://action";
export const UNLOAD_EVENT = "nexnotes://unload";
export const takePendingAction = () => invoke<string | null>("pending_action_take");
export const unloadReady = (generation: number, saved: boolean) => invoke("unload_ready", { generation, saved });
