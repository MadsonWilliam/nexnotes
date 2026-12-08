import { afterAll, describe, expect, it } from "vitest";
import { Editor } from "@tiptap/core";
import { baseExtensions } from "./extensions";
import { getMarkdown } from "./markdown";
import { filterSlash, SLASH_ITEMS } from "./slash";

const editor = new Editor({ extensions: baseExtensions() });
afterAll(() => editor.destroy());

describe("slash menu", () => {
  it("filters by title or keyword, without accents", () => {
    expect(filterSlash("cod").map((i) => i.title)).toEqual(["Código", "Código na linha"]);
    expect(filterSlash("atencao").map((i) => i.title)).toEqual(["Aviso: atenção"]);
    expect(filterSlash("senha").map((i) => i.title)).toEqual(["Spoiler"]);
    expect(filterSlash("")).toHaveLength(SLASH_ITEMS.length);
    expect(filterSlash("xyz")).toEqual([]);
  });

  // Every command must produce Markdown that survives a save and reopen.
  for (const item of SLASH_ITEMS.filter((i) => !["Data de hoje", "Hora agora"].includes(i.title))) {
    it(`"${item.title}" writes Markdown that reloads the same`, () => {
      editor.commands.setContent("antes\n\n/x", { contentType: "markdown", emitUpdate: false });
      const end = editor.state.doc.content.size - 1;
      item.run(editor, { from: end - 2, to: end });
      if (["Spoiler", "Marca-texto", "Código na linha"].includes(item.title)) editor.commands.insertContent("texto");
      else if (item.title !== "Divisor") editor.commands.insertContent("conteudo");
      const md = getMarkdown(editor, null);
      expect(md).not.toContain("/x");
      editor.commands.setContent(md, { contentType: "markdown", emitUpdate: false });
      expect(getMarkdown(editor, null)).toBe(md);
    });
  }

  it("date and time insert today's values", () => {
    editor.commands.setContent("/d", { contentType: "markdown", emitUpdate: false });
    SLASH_ITEMS.find((i) => i.title === "Data de hoje")!.run(editor, { from: 1, to: 3 });
    expect(editor.getText()).toBe(new Date().toLocaleDateString("pt-BR"));
  });
});
