/**
 * Text size and heading shortcuts (v1.1.2). Matched by the CHARACTER typed
 * (D-014): on ABNT2, Ctrl + "=" and Ctrl + "-" are their own keys, Ctrl + Shift + "="
 * reports "+", and Ctrl + Shift + 1/2/3 report "!", "@", "#".
 * Alt is never accepted: on Windows Ctrl + Alt is AltGr, and AltGr + 1/2/3
 * types "¹²³" on ABNT2.
 */

import { DEFAULT_APPEARANCE, FONT_SIZE_MAX, FONT_SIZE_MIN } from "../theme/theme";

export type SizeStep = "bigger" | "smaller" | "reset";

export const DEFAULT_FONT_SIZE = DEFAULT_APPEARANCE.fontSize;

type Keys = Pick<KeyboardEvent, "ctrlKey" | "metaKey" | "altKey" | "shiftKey" | "key">;

const ctrlOnly = (e: Keys) => (e.ctrlKey || e.metaKey) && !e.altKey;

/** Ctrl + "=" or "+" (numpad too) bigger, Ctrl + "-" smaller, Ctrl + "0" back to the default. */
export function sizeStepFromKey(e: Keys): SizeStep | null {
  if (!ctrlOnly(e)) return null;
  if (e.key === "=" || e.key === "+") return "bigger";
  if (e.key === "-" || e.key === "_") return "smaller";
  if (e.key === "0" && !e.shiftKey) return "reset";
  return null;
}

/** Ctrl + mouse wheel: up is bigger. */
export function sizeStepFromWheel(e: Pick<WheelEvent, "ctrlKey" | "metaKey" | "deltaY">): SizeStep | null {
  if (!(e.ctrlKey || e.metaKey) || e.deltaY === 0) return null;
  return e.deltaY < 0 ? "bigger" : "smaller";
}

export function nextFontSize(size: number, step: SizeStep): number {
  if (step === "reset") return DEFAULT_FONT_SIZE;
  const next = size + (step === "bigger" ? 1 : -1);
  return Math.min(FONT_SIZE_MAX, Math.max(FONT_SIZE_MIN, next));
}

const HEADING_KEYS: Record<string, 1 | 2 | 3> = { "1": 1, "!": 1, "2": 2, "@": 2, "3": 3, "#": 3 };

/** Ctrl + Shift + 1/2/3: heading level, or null. */
export function headingFromKey(e: Keys): 1 | 2 | 3 | null {
  if (!ctrlOnly(e) || !e.shiftKey) return null;
  return HEADING_KEYS[e.key] ?? null;
}
