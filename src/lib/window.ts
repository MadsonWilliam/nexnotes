import { invoke } from "@tauri-apps/api/core";

/** Esc hides the window, unless a future popup (menu, palette) handled it first. */
export function shouldHideOnKey(e: Pick<KeyboardEvent, "key" | "defaultPrevented" | "isComposing">): boolean {
  return e.key === "Escape" && !e.defaultPrevented && !e.isComposing;
}

export function hideWindow(): Promise<void> {
  return invoke("hide_window");
}

export type HotkeyStatus = {
  shortcut: string;
  /** Human message when the global shortcut could not be registered. */
  error: string | null;
};

export function getHotkeyStatus(): Promise<HotkeyStatus> {
  return invoke<HotkeyStatus>("hotkey_status");
}
