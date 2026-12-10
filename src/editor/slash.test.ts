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

import { place } from "./slash";

describe("slash menu placement (v1.1.1)", () => {
  // jsdom has no layout: give the "window" a size, like a 640 px tall NexNotes window.
  const H = 640;
  Object.defineProperty(document.documentElement, "clientHeight", { configurable: true, value: H });
  Object.defineProperty(document.documentElement, "clientWidth", { configurable: true, value: 440 });

  function menu(height: number) {
    const el = document.createElement("div");
    el.style.position = "fixed";
    el.getBoundingClientRect = () => ({ x: 0, y: 0, top: 0, left: 0, right: 220, bottom: height, width: 220, height, toJSON: () => ({}) }) as DOMRect;
    document.body.appendChild(el);
    return el;
  }
  const caret = (top: number) => () => ({ x: 40, y: top, top, left: 40, right: 41, bottom: top + 18, width: 1, height: 18, toJSON: () => ({}) }) as DOMRect;

  it("opens upwards when the '/' is near the bottom of the window", async () => {
    const el = menu(280);
    const bottom = H - 30;
    place(el, caret(bottom));
    await new Promise((r) => setTimeout(r, 0));
    expect(parseFloat(el.style.top)).toBeLessThan(bottom); // above the caret
    expect(parseFloat(el.style.top)).toBeGreaterThanOrEqual(0);
    el.remove();
  });

  it("opens below when there is room, and never taller than the space left", async () => {
    const el = menu(280);
    place(el, caret(40));
    await new Promise((r) => setTimeout(r, 0));
    expect(parseFloat(el.style.top)).toBeGreaterThan(40);
    const max = parseFloat(el.style.getPropertyValue("--nn-popup-max"));
    expect(max).toBeGreaterThanOrEqual(96);
    expect(max).toBeLessThanOrEqual(280);
    el.remove();
  });
});
