/** WCAG 2.x contrast helpers. Pure functions, no DOM. */

export type Rgb = { r: number; g: number; b: number };

const HEX = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;

export function parseHex(input: string): Rgb | null {
  const m = HEX.exec(input.trim());
  if (!m) return null;
  let h = m[1];
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16) };
}

export function toHex({ r, g, b }: Rgb): string {
  const p = (n: number) => Math.round(Math.min(255, Math.max(0, n))).toString(16).padStart(2, "0");
  return `#${p(r)}${p(g)}${p(b)}`.toUpperCase();
}

/** Relative luminance (WCAG). */
export function luminance({ r, g, b }: Rgb): number {
  const ch = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b);
}

export function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** `over` with alpha painted on `under` (sRGB blend, as the browser does). */
export function composite(over: Rgb, alpha: number, under: Rgb): Rgb {
  return {
    r: over.r * alpha + under.r * (1 - alpha),
    g: over.g * alpha + under.g * (1 - alpha),
    b: over.b * alpha + under.b * (1 - alpha),
  };
}

const WHITE: Rgb = { r: 255, g: 255, b: 255 };
const BLACK: Rgb = { r: 0, g: 0, b: 0 };

/** Text color to put ON a colored surface: white or black, whichever reads better. */
export function onColor(bg: Rgb): string {
  return contrast(WHITE, bg) >= contrast(BLACK, bg) ? "#FFFFFF" : "#000000";
}

function mix(a: Rgb, b: Rgb, t: number): Rgb {
  return { r: a.r + (b.r - a.r) * t, g: a.g + (b.g - a.g) * t, b: a.b + (b.b - a.b) * t };
}

/**
 * Makes `color` readable on `bg`: if the contrast is below `min`, it is moved
 * toward white (dark background) or black (light background) in small steps
 * until it passes. A black accent on a dark theme becomes a light grey, etc.
 */
export function ensureContrast(color: Rgb, bg: Rgb, min: number): { color: Rgb; adjusted: boolean } {
  if (contrast(color, bg) >= min) return { color, adjusted: false };
  const target = luminance(bg) < 0.5 ? WHITE : BLACK;
  for (let t = 0.02; t <= 1.0001; t += 0.02) {
    const c = mix(color, target, t);
    if (contrast(c, bg) >= min) return { color: c, adjusted: true };
  }
  return { color: target, adjusted: true };
}
