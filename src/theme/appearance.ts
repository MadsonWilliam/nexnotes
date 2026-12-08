import { invoke } from "@tauri-apps/api/core";
import { buildTokens, DEFAULT_APPEARANCE, sanitizeAppearance, type Appearance, type Effect } from "./theme";

const SETTING = "appearance";
/** First-paint hint only (D-041: the database is the source of truth). */
const HINT_KEY = "nexnotes.appearance.hint";

export type AppearanceApi = {
  load(): Promise<Appearance>;
  save(a: Appearance): Promise<void>;
  setEffect(effect: Effect, dark: boolean): Promise<void>;
};

export const appearanceApi: AppearanceApi = {
  async load() {
    const raw = await invoke<string | null>("setting_get", { name: SETTING });
    if (!raw) return DEFAULT_APPEARANCE;
    try {
      return sanitizeAppearance(JSON.parse(raw));
    } catch {
      return DEFAULT_APPEARANCE;
    }
  },
  save: (a) => invoke("setting_set", { name: SETTING, value: JSON.stringify(a) }),
  setEffect: (effect, dark) => invoke("window_set_effect", { effect, dark }),
};

export function readHint(): Appearance {
  try {
    const raw = window.localStorage.getItem(HINT_KEY);
    return raw ? sanitizeAppearance(JSON.parse(raw)) : DEFAULT_APPEARANCE;
  } catch {
    return DEFAULT_APPEARANCE;
  }
}

export function writeHint(a: Appearance): void {
  try {
    window.localStorage.setItem(HINT_KEY, JSON.stringify(a));
  } catch {
    /* convenience only */
  }
}

export function systemPrefersDark(): boolean {
  try {
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  } catch {
    return true;
  }
}

/** Writes the tokens on <html>. */
export function applyTokens(t: ReturnType<typeof buildTokens>, effect: Effect, root: HTMLElement = document.documentElement): void {
  for (const [k, v] of Object.entries(t.vars)) root.style.setProperty(k, v);
  root.dataset.theme = t.dark ? "dark" : "light";
  root.dataset.effect = effect;
  root.style.colorScheme = t.dark ? "dark" : "light";
}
