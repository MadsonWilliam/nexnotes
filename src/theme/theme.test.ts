import { describe, expect, it } from "vitest";
import { contrast, ensureContrast, onColor, parseHex, toHex } from "./contrast";
import { DIRECTIONS, type DirectionId } from "./palettes";
import { buildTokens, contrastPairs, DEFAULT_APPEARANCE, resolveDark, sanitizeAppearance, type Appearance } from "./theme";

const hex = (s: string) => parseHex(s)!;
const ratio = (a: string, b: string) => contrast(hex(a), hex(b));

describe("contrast helpers", () => {
  it("parses and prints hex", () => {
    expect(parseHex("#abc")).toEqual({ r: 170, g: 187, b: 204 });
    expect(parseHex("A78BFA")).toEqual({ r: 167, g: 139, b: 250 });
    expect(parseHex("roxo")).toBeNull();
    expect(parseHex("#12345")).toBeNull();
    expect(toHex({ r: 300, g: -4, b: 15.6 })).toBe("#FF0010");
  });

  it("matches known WCAG ratios", () => {
    expect(ratio("#000000", "#FFFFFF")).toBeCloseTo(21, 1);
    expect(ratio("#777777", "#FFFFFF")).toBeCloseTo(4.48, 1);
  });

  it("text on a colored surface is white or black, whichever reads better", () => {
    expect(onColor(hex("#000000"))).toBe("#FFFFFF");
    expect(onColor(hex("#FFFFFF"))).toBe("#000000");
    expect(onColor(hex("#FACC15"))).toBe("#000000"); // yellow
    expect(onColor(hex("#6D28D9"))).toBe("#FFFFFF"); // deep violet
  });

  it("ensureContrast leaves good colors alone and fixes bad ones", () => {
    const bg = hex("#14122B");
    expect(ensureContrast(hex("#A78BFA"), bg, 3).adjusted).toBe(false);
    const fixed = ensureContrast(hex("#000000"), bg, 3);
    expect(fixed.adjusted).toBe(true);
    expect(contrast(fixed.color, bg)).toBeGreaterThanOrEqual(3);
  });
});

describe("palettes pass WCAG AA (owner requirement, both themes)", () => {
  for (const id of Object.keys(DIRECTIONS) as DirectionId[]) {
    for (const theme of ["dark", "light"] as const) {
      it(`${DIRECTIONS[id].name} ${theme}`, () => {
        const failures = contrastPairs(DIRECTIONS[id][theme])
          .map((p) => ({ ...p, got: contrast(p.fg, p.bg) }))
          .filter((p) => p.got < p.min)
          .map((p) => `${p.name}: ${p.got.toFixed(2)} < ${p.min}`);
        expect(failures).toEqual([]);
      });
    }
  }
});

describe("custom accent stays readable (owner: black on dark → white text, etc.)", () => {
  const cases = ["#000000", "#FFFFFF", "#FACC15", "#808080", "#14122B", "#F7F6FC", "#A78BFA", "#6D28D9"];
  for (const id of Object.keys(DIRECTIONS) as DirectionId[]) {
    for (const dark of [true, false]) {
      for (const accent of cases) {
        it(`${id} ${dark ? "escuro" : "claro"} com ${accent}`, () => {
          const a: Appearance = { ...DEFAULT_APPEARANCE, direction: id, accent };
          const { vars } = buildTokens(a, dark);
          const bg = vars["--nn-bg-solid"];
          expect(ratio(vars["--nn-accent"], bg)).toBeGreaterThanOrEqual(3);
          expect(ratio(vars["--nn-accent-text"], bg)).toBeGreaterThanOrEqual(4.5);
          // Button label on the accent: the better of black/white, which is >= 4.5 except for
          // mid-tones where the best possible is still the max of the two.
          const on = vars["--nn-on-accent"];
          const best = Math.max(ratio("#FFFFFF", vars["--nn-accent"]), ratio("#000000", vars["--nn-accent"]));
          expect(ratio(on, vars["--nn-accent"])).toBeCloseTo(best, 5);
          expect(best).toBeGreaterThanOrEqual(4.5);
        });
      }
    }
  }

  it("tells the user when the chosen color had to be adjusted", () => {
    const black = buildTokens({ ...DEFAULT_APPEARANCE, accent: "#000000" }, true);
    expect(black.notices[0]).toContain("clareada");
    const white = buildTokens({ ...DEFAULT_APPEARANCE, accent: "#FFFFFF" }, false);
    expect(white.notices[0]).toContain("escurecida");
    expect(buildTokens(DEFAULT_APPEARANCE, true).notices).toEqual([]);
  });
});

describe("appearance settings", () => {
  it("system mode follows the OS; explicit modes win", () => {
    expect(resolveDark("system", true)).toBe(true);
    expect(resolveDark("system", false)).toBe(false);
    expect(resolveDark("dark", false)).toBe(true);
    expect(resolveDark("light", true)).toBe(false);
  });

  it("sanitizes anything read from storage", () => {
    expect(sanitizeAppearance(null)).toEqual(DEFAULT_APPEARANCE);
    expect(sanitizeAppearance({ direction: "neon", mode: "x", effect: 3, opacity: 10, accent: "roxo" })).toEqual(
      DEFAULT_APPEARANCE.opacity === 100 ? { ...DEFAULT_APPEARANCE, opacity: 60 } : DEFAULT_APPEARANCE,
    );
    expect(sanitizeAppearance({ direction: "ember", mode: "dark", effect: "mica", opacity: 85.4, accent: "#abc" })).toEqual({
      ...DEFAULT_APPEARANCE,
      direction: "ember",
      mode: "dark",
      effect: "mica",
      opacity: 85,
      accent: "#AABBCC",
    });
    expect(sanitizeAppearance({ opacity: Number.NaN }).opacity).toBe(100);
  });

  it("text options (M3): bad values fall back, size is clamped", () => {
    const a = sanitizeAppearance({ font: "comic", fontSize: 99, width: "huge", density: 2, corners: "square" });
    expect(a).toMatchObject({ font: "inter", fontSize: 22, width: "full", density: "normal", corners: "square" });
    expect(sanitizeAppearance({ fontSize: 3.2 }).fontSize).toBe(12);
    const v = buildTokens({ ...DEFAULT_APPEARANCE, font: "mono", width: "narrow", density: "compact", corners: "square", fontSize: 18 }, true).vars;
    expect(v["--nn-text-font"]).toMatch(/JetBrains Mono/);
    expect(v["--nn-text-max"]).toBe("560px");
    expect(v["--nn-text-size"]).toBe("18px");
    expect(v["--nn-radius"]).toBe("0px");
  });

  it("opacity below 100 makes the background translucent", () => {
    const t = buildTokens({ ...DEFAULT_APPEARANCE, opacity: 80 }, true);
    expect(t.vars["--nn-bg"]).toMatch(/^rgba\(.*0\.8\)$/);
    expect(buildTokens(DEFAULT_APPEARANCE, true).vars["--nn-bg"]).toBe("#14122B");
  });
});
