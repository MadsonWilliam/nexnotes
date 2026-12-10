/**
 * Internal shortcuts, editable in Settings (M3). A shortcut is Ctrl (+ Shift)
 * plus the CHARACTER typed, as the keyboard reports it (`KeyboardEvent.key`):
 * on the owner's ABNT2 keyboard that is the only reliable way (D-014).
 * Alt is never used: on Windows, AltGr arrives as Ctrl+Alt and would collide
 * with typing characters like "/" (AltGr+Q).
 */

export type Action = "new" | "search" | "commands" | "pin" | "duplicate" | "back" | "forward" | "settings";

export type Combo = { shift: boolean; key: string };
export type Keymap = Record<Action, string>;

export const ACTIONS: { id: Action; label: string }[] = [
  { id: "new", label: "Nova nota" },
  { id: "search", label: "Buscar notas" },
  { id: "commands", label: "Comandos" },
  { id: "pin", label: "Fixar nota" },
  { id: "duplicate", label: "Duplicar nota" },
  { id: "back", label: "Voltar para a nota anterior" },
  { id: "forward", label: "Avançar" },
  { id: "settings", label: "Configurações" },
];

export const DEFAULT_KEYMAP: Keymap = {
  new: "Ctrl+N",
  search: "Ctrl+P",
  commands: "Ctrl+K",
  pin: "Ctrl+Shift+P",
  duplicate: "Ctrl+D",
  back: "Ctrl+[",
  forward: "Ctrl+]",
  settings: "Ctrl+,",
};

/** Taken by the editor or by Windows text editing: never offered. */
const RESERVED = new Set(
  // Text editing, Tiptap marks/blocks (bold, italic, underline, code, strike, highlight,
  // lists, quote), copy code (Ctrl+Shift+C) and paste as plain text (Ctrl+Shift+V).
  // Shifted digits are listed both ways: the key reports "&" for Shift+7 on ABNT2.
  // Text size (Ctrl + = / - / 0, any Shift) and headings (Ctrl+Shift+1/2/3, "!@#" on ABNT2): v1.1.2.
  ["a", "b", "c", "i", "u", "v", "x", "y", "z", "e", "=", "+", "-", "_", "0"].concat(
    ["c", "v", "z", "s", "h", "b", "7", "8", "9", "&", "*", "(", "1", "!", "2", "@", "3", "#"].map((k) => `shift+${k}`),
  ),
);

export function parseCombo(text: string): Combo | null {
  const parts = text.split("+");
  // "Ctrl++" : the key itself is "+".
  if (text.endsWith("++")) parts.splice(parts.length - 2, 2, "+");
  const key = parts.pop();
  if (!key) return null;
  const mods = parts.map((p) => p.trim().toLowerCase());
  if (!mods.includes("ctrl") || mods.some((m) => m !== "ctrl" && m !== "shift")) return null;
  const k = key.length === 1 ? key.toLowerCase() : key;
  if (!k.trim() && k !== " ") return null;
  if (k.length !== 1) return null;
  return { shift: mods.includes("shift"), key: k };
}

export function formatCombo(c: Combo): string {
  return `Ctrl+${c.shift ? "Shift+" : ""}${c.key.length === 1 ? c.key.toUpperCase() : c.key}`;
}

const id = (c: Combo) => `${c.shift ? "shift+" : ""}${c.key}`;

export function isReserved(c: Combo): boolean {
  return RESERVED.has(id(c)) || RESERVED.has(c.key);
}

/** A combo from a key press while recording, or null (no Ctrl, Alt/AltGr, a lone modifier). */
export function comboFromEvent(e: Pick<KeyboardEvent, "ctrlKey" | "metaKey" | "altKey" | "shiftKey" | "key">): Combo | null {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return null;
  if (e.key.length !== 1) return null; // Control, Shift, F-keys, arrows…
  return { shift: e.shiftKey, key: e.key.toLowerCase() };
}

export function matches(e: Pick<KeyboardEvent, "ctrlKey" | "metaKey" | "altKey" | "shiftKey" | "key">, combo: string): boolean {
  const c = parseCombo(combo);
  const got = comboFromEvent(e);
  return !!c && !!got && c.shift === got.shift && c.key === got.key;
}

/** Stored keymap → valid keymap: unknown, invalid, reserved or repeated entries fall back to the default. */
export function sanitizeKeymap(raw: unknown): Keymap {
  const r = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const out = { ...DEFAULT_KEYMAP };
  for (const { id: a } of ACTIONS) {
    const v = r[a];
    if (v === "") out[a] = ""; // the user removed this shortcut
    const c = typeof v === "string" ? parseCombo(v) : null;
    if (c && !isReserved(c)) out[a] = formatCombo(c);
  }
  // Two actions on one combo: the first keeps it, the other has none.
  const used = new Set<string>();
  for (const { id: a } of ACTIONS) {
    const c = parseCombo(out[a]);
    if (!c) continue;
    if (used.has(id(c))) out[a] = "";
    else used.add(id(c));
  }
  return out;
}

/** Why `combo` cannot be used for `action`, or null if it can. */
export function conflict(map: Keymap, action: Action, combo: Combo): string | null {
  if (isReserved(combo)) return `${formatCombo(combo)} é do editor (copiar, colar, desfazer, negrito…).`;
  for (const { id: a, label } of ACTIONS) {
    if (a !== action && map[a] && parseCombo(map[a]) && id(parseCombo(map[a])!) === id(combo)) {
      return `${formatCombo(combo)} já é de "${label}".`;
    }
  }
  return null;
}
