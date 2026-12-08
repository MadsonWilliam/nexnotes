import { describe, expect, it } from "vitest";
import { deriveTitle, UNTITLED } from "./title";

// Same cases as `title_rules` in src-tauri/src/db/notes.rs.
describe("deriveTitle", () => {
  it("matches the Rust rules", () => {
    expect(deriveTitle("primeira linha é titulo\n\nola")).toBe("primeira linha é titulo");
    expect(deriveTitle("\n\n   \n## Script pausa\ncorpo")).toBe("Script pausa");
    expect(deriveTitle("- [ ] comprar pão")).toBe("comprar pão");
    expect(deriveTitle("   ")).toBe(UNTITLED);
    expect(deriveTitle("###")).toBe(UNTITLED);
    expect(Array.from(deriveTitle("a".repeat(300)))).toHaveLength(121);
  });

  it("counts emojis as one character when cutting", () => {
    const t = deriveTitle("🚀".repeat(200));
    expect(Array.from(t)).toHaveLength(121);
  });
});
