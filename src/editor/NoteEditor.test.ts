import { describe, expect, it } from "vitest";
import { Editor } from "@tiptap/core";
import { cleanPastedHtml, loadMarkdown, textStats } from "./NoteEditor";
import { baseExtensions } from "./extensions";

describe("loading never loses a note (review M1)", () => {
  it("valid Markdown loads as a document", () => {
    const ed = new Editor({ extensions: baseExtensions() });
    expect(loadMarkdown(ed, "# x\n\ny")).toEqual({ raw: false });
    ed.destroy();
  });

  it("if the parser fails, the exact text opens in a code block", () => {
    const real = new Editor({ extensions: baseExtensions() });
    // A stand-in whose Markdown load throws (a parser edge case); other loads go to the real editor.
    const fake = {
      commands: {
        setContent: (c: unknown, o: { contentType?: string; emitUpdate?: boolean }) => {
          if (o?.contentType === "markdown") throw new Error("Invalid content for node callout");
          return real.commands.setContent(c as never, o as never);
        },
      },
      get state() {
        return real.state;
      },
    } as unknown as Editor;
    const text = "texto estranho\n> [!NOTE]\n| a | b |";
    expect(loadMarkdown(fake, text)).toEqual({ raw: true });
    const first = real.getJSON().content?.[0] as { type?: string; content?: { text?: string }[] } | undefined;
    expect(first?.type).toBe("codeBlock");
    expect(first?.content?.[0]?.text).toBe(text); // the exact stored text, nothing lost
    real.destroy();
  });
});

describe("speed", () => {
  // Measures the Markdown work without the DOM (jsdom builds DOM far slower than WebView2).
  it("parse and serialize of a ~1 MB note (numbers go to the M1 report)", () => {
    const ed = new Editor({ extensions: baseExtensions(), element: undefined });
    const mgr = (ed as unknown as { markdown: { parse(md: string): unknown; serialize(json: unknown): string } }).markdown;
    const para = "Get-Process srmm-agent | Stop-Process -Force # ação 🚀 e mais texto comum aqui\n\n";
    const big = para.repeat(Math.ceil(1_000_000 / para.length));
    let t = performance.now();
    const json = mgr.parse(big);
    const parseMs = performance.now() - t;
    t = performance.now();
    const md = mgr.serialize(json);
    const serMs = performance.now() - t;
    expect(md.length).toBeGreaterThan(900_000);
    console.info(`~1 MB: parse ${parseMs.toFixed(0)} ms, serialize ${serMs.toFixed(0)} ms`);
    // Was ~37 s before FastTaskList (quadratic stock task-list tokenizer).
    expect(parseMs).toBeLessThan(2000);
    expect(serMs).toBeLessThan(2000);
    ed.destroy();
  }, 20_000);
});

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
