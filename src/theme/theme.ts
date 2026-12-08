import { composite, ensureContrast, onColor, parseHex, toHex, type Rgb } from "./contrast";
import { DIRECTIONS, type DirectionId, type Palette } from "./palettes";

export type Mode = "dark" | "light" | "system";
export type Effect = "none" | "mica" | "acrylic";

export type Appearance = {
  direction: DirectionId;
  mode: Mode;
  /** Custom accent (hex) or null for the direction's own. */
  accent: string | null;
  effect: Effect;
  /** Background opacity, 60–100 (%). */
  opacity: number;
};

export const DEFAULT_APPEARANCE: Appearance = {
  direction: "iris",
  mode: "system",
  accent: null,
  effect: "none",
  opacity: 100,
};

export const OPACITY_MIN = 60;

/** Settings come from storage: never trust their shape. */
export function sanitizeAppearance(raw: unknown): Appearance {
  const r = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const d = DEFAULT_APPEARANCE;
  const direction = typeof r.direction === "string" && r.direction in DIRECTIONS ? (r.direction as DirectionId) : d.direction;
  const mode = r.mode === "dark" || r.mode === "light" || r.mode === "system" ? r.mode : d.mode;
  const effect = r.effect === "none" || r.effect === "mica" || r.effect === "acrylic" ? r.effect : d.effect;
  const accent = typeof r.accent === "string" && parseHex(r.accent) ? toHex(parseHex(r.accent)!) : null;
  const n = typeof r.opacity === "number" && Number.isFinite(r.opacity) ? Math.round(r.opacity) : d.opacity;
  return { direction, mode, accent, effect, opacity: Math.min(100, Math.max(OPACITY_MIN, n)) };
}

export function resolveDark(mode: Mode, systemPrefersDark: boolean): boolean {
  return mode === "system" ? systemPrefersDark : mode === "dark";
}

export type Tokens = {
  vars: Record<string, string>;
  /** Human notes about automatic adjustments (e.g. "a cor foi clareada"). */
  notices: string[];
  dark: boolean;
};

const rgb = (hex: string): Rgb => parseHex(hex)!;
const rgba = (c: Rgb, a: number) => `rgba(${Math.round(c.r)}, ${Math.round(c.g)}, ${Math.round(c.b)}, ${a})`;

/**
 * Builds every CSS variable for an appearance. Guarantees, for ANY accent:
 * - accent is at least 3:1 against the background (UI parts: buttons, focus);
 * - accent used as text (links, "Salvo") is at least 4.5:1;
 * - text on top of the accent (button labels) is white or black, whichever reads better.
 */
export function buildTokens(a: Appearance, dark: boolean): Tokens {
  const p: Palette = DIRECTIONS[a.direction][dark ? "dark" : "light"];
  const notices: string[] = [];
  const bg = rgb(p.bg);

  const chosen = a.accent ? parseHex(a.accent) : null;
  const base = chosen ?? rgb(p.accent);
  const ui = ensureContrast(base, bg, 3);
  const text = ensureContrast(base, bg, 4.5);
  if (chosen && ui.adjusted) {
    notices.push(
      dark
        ? "A cor escolhida sumiria no tema escuro: ela foi clareada para continuar visível."
        : "A cor escolhida sumiria no tema claro: ela foi escurecida para continuar visível.",
    );
  }

  const alpha = a.opacity / 100;
  const vars: Record<string, string> = {
    "--nn-bg": alpha < 1 ? rgba(bg, alpha) : p.bg,
    "--nn-bg-solid": p.bg,
    "--nn-bar": alpha < 1 ? rgba(rgb(p.bar), Math.min(1, alpha + 0.05)) : p.bar,
    "--nn-surface": p.surf,
    "--nn-code": p.code,
    "--nn-text": p.text,
    "--nn-muted": p.muted,
    "--nn-line": p.line,
    "--nn-accent": toHex(ui.color),
    "--nn-accent-text": toHex(text.color),
    "--nn-on-accent": onColor(ui.color),
    "--nn-accent-soft": rgba(ui.color, dark ? 0.18 : 0.12),
    "--nn-focus": rgba(ui.color, 0.55),
    "--nn-mark": p.markAlpha < 1 ? rgba(rgb(p.mark), p.markAlpha) : p.mark,
    "--nn-code-str": p.str,
    "--nn-code-kw": p.kw,
    "--nn-code-var": p.var,
    "--nn-warn": p.warn,
    "--nn-danger": p.danger,
    "--nn-shadow": dark ? "0 12px 32px rgba(0, 0, 0, 0.45)" : "0 12px 32px rgba(20, 16, 50, 0.16)",
  };
  return { vars, notices, dark };
}

/** Contrast pairs the palette must satisfy (used by tests and by the showcase). */
export function contrastPairs(p: Palette): { name: string; fg: Rgb; bg: Rgb; min: number }[] {
  const bg = rgb(p.bg);
  const markOnBg = composite(rgb(p.mark), p.markAlpha, bg);
  return [
    { name: "texto/fundo", fg: rgb(p.text), bg, min: 4.5 },
    { name: "texto/barra", fg: rgb(p.text), bg: rgb(p.bar), min: 4.5 },
    { name: "texto/superfície", fg: rgb(p.text), bg: rgb(p.surf), min: 4.5 },
    { name: "secundário/fundo", fg: rgb(p.muted), bg, min: 4.5 },
    { name: "secundário/barra", fg: rgb(p.muted), bg: rgb(p.bar), min: 4.5 },
    { name: "secundário/superfície", fg: rgb(p.muted), bg: rgb(p.surf), min: 4.5 },
    { name: "texto/código", fg: rgb(p.text), bg: rgb(p.code), min: 4.5 },
    { name: "string/código", fg: rgb(p.str), bg: rgb(p.code), min: 4.5 },
    { name: "palavra-chave/código", fg: rgb(p.kw), bg: rgb(p.code), min: 4.5 },
    { name: "variável/código", fg: rgb(p.var), bg: rgb(p.code), min: 4.5 },
    { name: "texto/marca-texto", fg: rgb(p.text), bg: markOnBg, min: 4.5 },
    { name: "destaque/fundo (UI)", fg: rgb(p.accent), bg, min: 3 },
    { name: "atenção/fundo", fg: rgb(p.warn), bg, min: 4.5 },
    { name: "erro/fundo", fg: rgb(p.danger), bg, min: 4.5 },
  ];
}
