import { describe, expect, it } from "vitest";
import { cleanPastedHtml, textStats } from "./NoteEditor";

describe("paste from web pages", () => {
  it("drops styles, classes, scripts and event handlers; keeps links and structure", () => {
    const dirty =
      '<style>p{color:red}</style><p class="x" style="color:#f00;font-family:Comic" onclick="alert(1)">Oi <a href="https://a.com" style="color:blue" target="_blank">link</a></p><script>alert(1)</script><ul><li style="x">um</li></ul>';
    const clean = cleanPastedHtml(dirty);
    expect(clean).toBe('<p>Oi <a href="https://a.com">link</a></p><ul><li>um</li></ul>');
  });
});

describe("stats", () => {
  it("counts characters like Rust and words by whitespace", () => {
    expect(textStats("")).toEqual({ chars: 0, words: 0 });
    expect(textStats("Pausa do agente\n\n🚀 ok")).toEqual({ chars: 21, words: 5 });
  });
});
