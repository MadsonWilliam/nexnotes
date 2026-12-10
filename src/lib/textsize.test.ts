import { describe, expect, it } from "vitest";
import { headingFromKey, nextFontSize, sizeStepFromKey, sizeStepFromWheel } from "./textsize";
import { isReserved } from "./keymap";

const k = (key: string, o: { shift?: boolean; alt?: boolean; ctrl?: boolean } = {}) => ({
  key,
  ctrlKey: o.ctrl ?? true,
  metaKey: false,
  altKey: !!o.alt,
  shiftKey: !!o.shift,
});

describe("text size keys (by character, ABNT2)", () => {
  it("maps = + - _ 0, never with AltGr nor without Ctrl", () => {
    expect(sizeStepFromKey(k("="))).toBe("bigger");
    expect(sizeStepFromKey(k("+", { shift: true }))).toBe("bigger");
    expect(sizeStepFromKey(k("-"))).toBe("smaller");
    expect(sizeStepFromKey(k("0"))).toBe("reset");
    expect(sizeStepFromKey(k("=", { alt: true }))).toBeNull();
    expect(sizeStepFromKey(k("=", { ctrl: false }))).toBeNull();
    expect(sizeStepFromKey(k("9"))).toBeNull();
  });

  it("wheel up is bigger; no Ctrl, no change", () => {
    expect(sizeStepFromWheel({ ctrlKey: true, metaKey: false, deltaY: -3 })).toBe("bigger");
    expect(sizeStepFromWheel({ ctrlKey: true, metaKey: false, deltaY: 3 })).toBe("smaller");
    expect(sizeStepFromWheel({ ctrlKey: false, metaKey: false, deltaY: 3 })).toBeNull();
  });

  it("steps by 1 px inside 12..22 and resets to 15", () => {
    expect(nextFontSize(15, "bigger")).toBe(16);
    expect(nextFontSize(22, "bigger")).toBe(22);
    expect(nextFontSize(12, "smaller")).toBe(12);
    expect(nextFontSize(20, "reset")).toBe(15);
  });

  it("headings: Ctrl+Shift with 1/2/3 or !@#; AltGr (¹²³) is left alone", () => {
    expect(headingFromKey(k("!", { shift: true }))).toBe(1);
    expect(headingFromKey(k("@", { shift: true }))).toBe(2);
    expect(headingFromKey(k("#", { shift: true }))).toBe(3);
    expect(headingFromKey(k("2", { shift: true }))).toBe(2);
    expect(headingFromKey(k("@"))).toBeNull();
    expect(headingFromKey(k("¹", { alt: true, shift: true }))).toBeNull();
  });

  it("these keys cannot be given to another action in Settings", () => {
    for (const c of [{ shift: false, key: "=" }, { shift: false, key: "-" }, { shift: false, key: "0" }, { shift: true, key: "+" }, { shift: true, key: "!" }, { shift: true, key: "@" }, { shift: true, key: "#" }]) {
      expect(isReserved(c)).toBe(true);
    }
  });
});
