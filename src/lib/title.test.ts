import { describe, expect, it } from "vitest";
import { deriveTitle, isBlank, UNTITLED } from "./title";

// Same cases as `title_rules` in src-tauri/src/db/notes.rs.
describe("deriveTitle", () => {
  it("matches the Rust rules", () => {
    expect(deriveTitle("primeira linha é titulo\n\nola")).toBe("primeira linha é titulo");
    expect(deriveTitle("\n\n   \n## Script pausa\ncorpo")).toBe("Script pausa");
    expect(deriveTitle("- [ ] comprar pão")).toBe("comprar pão");
    expect(deriveTitle("   ")).toBe(UNTITLED);
    expect(deriveTitle("###")).toBe(UNTITLED);
    expect(Array.from(deriveTitle("a".repeat(300)))).toHaveLength(121);
    // Edge cases found in the E02 review (same list in Rust).
    expect(deriveTitle("﻿# Título com BOM")).toBe("Título com BOM");
    expect(deriveTitle("﻿\nsegunda")).toBe("segunda");
    expect(deriveTitle("\u0085 \nNEL")).toBe("NEL");
    expect(deriveTitle("\r\n\r\nCRLF\r\nx")).toBe("CRLF");
    expect(deriveTitle("> citação")).toBe("citação");
    expect(deriveTitle("- [x] feito")).toBe("feito");
    // M1: Markdown out of titles; spoilers never shown (same list in notes.rs).
    expect(deriveTitle("Senha ||abc-123|| do painel")).toBe("Senha ••• do painel");
    expect(deriveTitle("preço 5\\*3 e a\\_b")).toBe("preço 5*3 e a_b");
    expect(deriveTitle("**Pausa** do ==agente== `x` ~~y~~")).toBe("Pausa do agente x y");
    expect(deriveTitle("&#32;   recuado &lt;tag&gt; &amp;")).toBe("recuado <tag> &");
    expect(deriveTitle("\\|\\|não é spoiler")).toBe("||não é spoiler");
    expect(deriveTitle("||só abre")).toBe("||só abre");
    expect(deriveTitle("||segredo||")).toBe("•••");
  });

  it("isBlank uses the same set as Rust (BOM and NEL included)", () => {
    expect(isBlank(" \n\t\r﻿\u0085　 ")).toBe(true);
    expect(isBlank("")).toBe(true);
    expect(isBlank(" a ")).toBe(false);
  });

  it("counts emojis as one character when cutting", () => {
    const t = deriveTitle("🚀".repeat(200));
    expect(Array.from(t)).toHaveLength(121);
  });
});
