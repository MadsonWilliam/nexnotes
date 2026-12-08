import { afterAll, describe, expect, it } from "vitest";
import { Editor } from "@tiptap/core";
import { baseExtensions } from "./extensions";
import { getMarkdown, normalizeOut, roundTripsIdentically } from "./markdown";

/** One headless editor with exactly the app's extensions. */
const editor = new Editor({ extensions: baseExtensions() });
afterAll(() => editor.destroy());

function through(md: string): string {
  editor.commands.setContent(md, { contentType: "markdown", emitUpdate: false });
  return getMarkdown(editor, md);
}

/** Notes that must come back byte for byte (what the owner writes every day). */
const IDENTICAL: Record<string, string> = {
  "texto simples": "Pausa do agente\n\nPara outro tempo, troque o valor abaixo.",
  "quebras simples": "linha 1\nlinha 2\nlinha 3",
  "linhas em branco seguidas": "titulo\n\n\n\ndepois de 3 vazias",
  "código com linguagem": "Script\n\n```powershell\n$Minutos = 10\nStop-Service X -Force\n```\n\nfim",
  "código sem linguagem": "```\ncodigo\n```",
  "código no fim": "texto\n\n```bash\nls -la\n```",
  "código com crases dentro": "```js\nconst s = `x ${y}`\n```",
  tarefas: "- [x] feito\n- [ ] fazer",
  lista: "- um\n- dois\n  - sub",
  numerada: "1. um\n2. dois",
  "marcas": "**negrito** *italico* ~~riscado~~ `code` ==marca==",
  spoiler: "senha ||abc-123|| aqui",
  "spoiler com marca dentro": "||**forte**||",
  "link com texto": "veja [site](https://exemplo.com)",
  "link solto": "abre https://nextask.nexium.solutions/p/abc no navegador",
  "tags": "#cliente #script",
  "título markdown": "# Titulo\n\ncorpo",
  citação: "> citado\n> mais",
  "aviso NOTE": "> [!NOTE]\n> atenção",
  "aviso WARNING com 2 parágrafos": "> [!WARNING]\n> primeiro\n>\n> segundo",
  "aviso no meio": "antes\n\n> [!TIP]\n> dica\n\ndepois",
  divisor: "a\n\n---\n\nb",
  emoji: "🚀 ção 👩🏽‍💻",
  "espaços no fim": "fim com espaços   ",
  "termina com quebra": "nota\n",
  "nota real (print do dono)":
    "Pausa o Nexium RMM por alguns minutos e religa sozinho\n\n```powershell\n$Minutos = 10\n$dir = \"$env:ProgramFiles\\SolutionsRMM\\data\"\nif (-not (Get-Service SolutionsRMMAgent -ErrorAction SilentlyContinue)) { 'nao instalado'; exit 1 }\n```",
};

/** Known, accepted normalizations: the screen shows the same thing, the stored text changes. */
const NORMALIZED: { name: string; md: string; out: string }[] = [
  { name: "asterisco solto vira escape", md: "preço 5*3 = 15", out: "preço 5\\*3 = 15" },
  { name: "sublinhado no meio de palavra", md: "a_b_c", out: "a\\_b\\_c" },
  { name: "html vira texto", md: "<tag>", out: "&lt;tag&gt;" },
  { name: "CRLF vira LF", md: "a\r\nb", out: "a\nb" },
  { name: "negrito por fora do spoiler vira por dentro", md: "**||x||**", out: "||**x**||" },
  {
    name: "link solto com _ ou & vai para colchetes (endereço intacto)",
    md: "ver https://a.com/a_b_c?x=1&y=2",
    out: "ver [https://a.com/a\\_b\\_c?x=1&amp;y=2](https://a.com/a_b_c?x=1&y=2)",
  },
];

describe("round trip: what must come back identical", () => {
  for (const [name, md] of Object.entries(IDENTICAL)) {
    it(name, () => {
      expect(through(md)).toBe(md);
      expect(roundTripsIdentically(editor, md)).toBe(true);
    });
  }
});

describe("round trip: accepted normalizations are detected (safety copy is taken)", () => {
  for (const c of NORMALIZED) {
    it(c.name, () => {
      expect(through(c.md)).toBe(c.out);
      // CRLF is folded on purpose: it is not reported as a change.
      expect(roundTripsIdentically(editor, c.md)).toBe(c.name === "CRLF vira LF");
    });
  }

  it("a normalized text is stable from then on (no drift on every save)", () => {
    for (const c of NORMALIZED) expect(through(c.out)).toBe(c.out);
  });
});

describe("structure is really parsed (not kept as plain text)", () => {
  it("spoiler, callout and code block become nodes/marks", () => {
    editor.commands.setContent("||x||\n\n> [!NOTE]\n> y\n\n```sql\nselect 1\n```", { contentType: "markdown", emitUpdate: false });
    const json = JSON.stringify(editor.getJSON());
    expect(json).toContain('"type":"spoiler"');
    expect(json).toContain('"type":"callout"');
    expect(json).toContain('"kind":"NOTE"');
    expect(json).toContain('"language":"sql"');
  });

  it("a URL with _ and & keeps its exact address after save and reopen", () => {
    const once = through("ver https://a.com/a_b_c?x=1&y=2");
    editor.commands.setContent(once, { contentType: "markdown", emitUpdate: false });
    expect(editor.getHTML()).toContain('href="https://a.com/a_b_c?x=1&amp;y=2"'); // &amp; is HTML escaping of &
    expect(editor.getText()).toContain("https://a.com/a_b_c?x=1&y=2");
  });

  it("only safe link protocols become links", () => {
    editor.commands.setContent("[x](javascript:alert(1)) e [y](https://ok.com)", { contentType: "markdown", emitUpdate: false });
    const html = editor.getHTML();
    expect(html).not.toContain("javascript:");
    expect(html).toContain('href="https://ok.com"');
  });
});

describe("normalizeOut", () => {
  it("keeps the original ending, drops the serializer's extra one", () => {
    expect(normalizeOut("- a\n\n", "- a")).toBe("- a");
    expect(normalizeOut("x\n\n", "x\n")).toBe("x\n");
    expect(normalizeOut("x\n\n", null)).toBe("x");
  });
});
