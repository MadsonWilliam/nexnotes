import { describe, expect, it } from "vitest";
import { comboFromEvent, conflict, DEFAULT_KEYMAP, formatCombo, matches, parseCombo, sanitizeKeymap } from "./keymap";

const ev = (key: string, o: { shift?: boolean; alt?: boolean; ctrl?: boolean } = {}) => ({
  key,
  ctrlKey: o.ctrl ?? true,
  metaKey: false,
  altKey: o.alt ?? false,
  shiftKey: o.shift ?? false,
});

describe("internal shortcuts (M3)", () => {
  it("parse and format round trip, including Ctrl+, and Ctrl++", () => {
    for (const s of ["Ctrl+N", "Ctrl+Shift+P", "Ctrl+[", "Ctrl+,", "Ctrl++"]) expect(formatCombo(parseCombo(s)!)).toBe(s);
    expect(parseCombo("Alt+N")).toBeNull();
    expect(parseCombo("N")).toBeNull();
    expect(parseCombo("Ctrl+F12")).toBeNull();
  });

  it("matches by the character typed, never with Alt/AltGr", () => {
    expect(matches(ev("n"), "Ctrl+N")).toBe(true);
    expect(matches(ev("N", { shift: true }), "Ctrl+N")).toBe(false);
    expect(matches(ev("P", { shift: true }), "Ctrl+Shift+P")).toBe(true);
    expect(matches(ev("/", { alt: true }), "Ctrl+/")).toBe(false); // AltGr+Q on ABNT2
    expect(matches(ev(",", { ctrl: false }), "Ctrl+,")).toBe(false);
  });

  it("recording ignores lone modifiers and Alt", () => {
    expect(comboFromEvent(ev("Control"))).toBeNull();
    expect(comboFromEvent(ev("q", { alt: true }))).toBeNull();
    expect(comboFromEvent(ev("J", { shift: true }))).toEqual({ shift: true, key: "j" });
  });

  it("bad stored values fall back; duplicates keep the first; blank means none", () => {
    expect(sanitizeKeymap("lixo")).toEqual(DEFAULT_KEYMAP);
    const k = sanitizeKeymap({ new: "Ctrl+J", search: "Ctrl+J", pin: "Ctrl+C", back: "", forward: "Alt+]" });
    expect(k.new).toBe("Ctrl+J");
    expect(k.search).toBe("");
    expect(k.pin).toBe(DEFAULT_KEYMAP.pin); // Ctrl+C is copy
    expect(k.back).toBe("");
    expect(k.forward).toBe(DEFAULT_KEYMAP.forward);
  });

  it("a default that collides with a custom one loses", () => {
    const k = sanitizeKeymap({ new: "Ctrl+P" });
    expect(k.new).toBe("Ctrl+P");
    expect(k.search).toBe("");
  });

  it("conflicts are explained", () => {
    expect(conflict(DEFAULT_KEYMAP, "new", { shift: false, key: "p" })).toMatch(/Buscar notas/);
    expect(conflict(DEFAULT_KEYMAP, "new", { shift: false, key: "b" })).toMatch(/editor/);
    expect(conflict(DEFAULT_KEYMAP, "new", { shift: false, key: "j" })).toBeNull();
    expect(conflict(DEFAULT_KEYMAP, "new", { shift: false, key: "n" })).toBeNull(); // its own
  });
});
