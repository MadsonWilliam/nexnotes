/**
 * Document -> Markdown -> document must give back the SAME document.
 * This is what happens on every save + reopen. The M1 review found that the
 * Markdown -> Markdown tests alone missed text turning into other blocks (H1),
 * code fences breaking (H2) and spoilers losing their mark (M2).
 */
import { afterAll, describe, expect, it } from "vitest";
import { Editor, type JSONContent } from "@tiptap/core";
import { baseExtensions } from "./extensions";
import { getMarkdown } from "./markdown";

const editor = new Editor({ extensions: baseExtensions() });
afterAll(() => editor.destroy());

function cycle(doc: JSONContent): { md: string; back: JSONContent } {
  editor.commands.setContent(doc, { emitUpdate: false });
  const before = editor.getJSON();
  const md = getMarkdown(editor, null);
  editor.commands.setContent(md, { contentType: "markdown", emitUpdate: false });
  expect(editor.state.doc.check()).toBeUndefined(); // valid document
  return { md, back: editor.getJSON(), ...{ before } } as { md: string; back: JSONContent } & { before: JSONContent };
}

const p = (...content: JSONContent[]): JSONContent => ({ type: "paragraph", content });
const t = (text: string, marks?: JSONContent["marks"]): JSONContent => (marks ? { type: "text", text, marks } : { type: "text", text });
const doc = (...content: JSONContent[]): JSONContent => ({ type: "doc", content });

function expectSame(d: JSONContent) {
  const r = cycle(d) as { md: string; back: JSONContent; before: JSONContent };
  expect(r.back, `Markdown salvo: ${JSON.stringify(r.md)}`).toEqual(r.before);
}

describe("plain text typed or pasted never turns into something else (review H1)", () => {
  const lines = [
    "# pausa o agente",
    "## comentário",
    "#cliente #script",
    "    Start-Sleep 600",
    "\tcom tab",
    "  dois espaços",
    "- item",
    "+ item",
    "1. passo",
    "2) passo",
    "2026. ano",
    "---",
    "- - -",
    "===",
    "> citação",
    "||senha|| escrito à mão",
    "==marca== escrita à mão",
    "cmd1 || cmd2",
    "a == b",
    "C:\\Temp\\*.log",
    "\\\\servidor\\share",
    "preço 5*3 = 15 e a_b_c",
    "<tag> & &amp;",
    "[x] não é tarefa",
    "~~não riscado~~",
  ];
  for (const line of lines) {
    it(JSON.stringify(line), () => expectSame(doc(p(t(line)))));
  }

  it("a pasted PowerShell script (one paragraph per line) comes back line by line", () => {
    expectSame(
      doc(
        p(t("# pausa o agente")),
        p(t("Stop-Service X")),
        p(t("    Start-Sleep 600")),
        p(t("    Start-Service X")),
        p(t("- item")),
        p(t("---")),
        p(t("#### passo 4")),
      ),
    );
  });

  it("the same lines inside one paragraph (hard breaks)", () => {
    expectSame(doc(p(t("linha"), { type: "hardBreak" }, t("# não é título"), { type: "hardBreak" }, t("    recuada"))));
  });

  it("inside a task item and a callout too", () => {
    expectSame(
      doc(
        { type: "taskList", content: [{ type: "taskItem", attrs: { checked: false }, content: [p(t("# tarefa com cerquilha"))] }] },
        { type: "callout", attrs: { kind: "WARNING" }, content: [p(t("- não é lista"))] },
      ),
    );
  });
});

describe("code blocks keep any content (review H2)", () => {
  const code = (text: string, language: string | null = null): JSONContent => ({ type: "codeBlock", attrs: { language }, content: [t(text)] });
  for (const c of ["```js\nx\n```", "````\ndentro\n````", "a ``` b", "`", "||x|| e ==y== e # e - e    recuo"]) {
    it(JSON.stringify(c), () => expectSame(doc(code(c, "markdown"))));
  }
  it("stable over several saves (no drift)", () => {
    let md = "";
    editor.commands.setContent(doc(code("```js\nx\n```")), { emitUpdate: false });
    for (let i = 0; i < 3; i++) {
      md = getMarkdown(editor, null);
      editor.commands.setContent(md, { contentType: "markdown", emitUpdate: false });
    }
    expect(getMarkdown(editor, null)).toBe(md);
    expect(md).toBe("````\n```js\nx\n```\n````");
  });
});

describe("spoilers keep their content and their mark (review M2)", () => {
  const spoiler = (s: string) => t(s, [{ type: "spoiler" }]);
  for (const s of ["abc|123", "a|b|c", "a||b", "senha"]) {
    it(JSON.stringify(s), () => expectSame(doc(p(t("senha: "), spoiler(s), t(" fim")))));
  }
});

describe("other content", () => {
  it("heading level 4 to 6 are kept", () => {
    for (const level of [4, 5, 6]) expectSame(doc({ type: "heading", attrs: { level }, content: [t("passo")] }, p(t("x"))));
  });

  it("link with space and parentheses keeps its address (review L4)", () => {
    expectSame(doc(p(t("doc", [{ type: "link", attrs: { href: "https://a.com/a b(1)", target: null, rel: "noopener noreferrer nofollow", class: null } }]))));
  });

  it("callout inside a tight list becomes a valid document (review M1)", () => {
    editor.commands.setContent("- a\n  > [!NOTE]\n  > b", { contentType: "markdown", emitUpdate: false });
    expect(editor.state.doc.check()).toBeUndefined();
    expect(() => editor.commands.insertContent("ZZ")).not.toThrow();
  });

  it("callout kind from pasted HTML is clamped (review L3)", () => {
    editor.commands.setContent('<div data-callout="BOGUS"><p>x</p></div>', { emitUpdate: false });
    expect(getMarkdown(editor, null)).toBe("> [!NOTE]\n> x");
  });
});
