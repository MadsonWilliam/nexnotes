/**
 * Makes the Beta Markdown serializer safe for plain text (M1 review, H1).
 *
 * @tiptap/markdown 3.35.2 only escapes \ ` * _ [ ] ~ inside text. Typed or
 * pasted plain text such as a PowerShell comment "# pausa", an indented line,
 * "- item", "1. passo", "---" or "senha ||x||" was saved raw and came back as a
 * heading / code block / list / rule / spoiler, losing characters.
 */
import { Extension, type Editor } from "@tiptap/core";
import Paragraph from "@tiptap/extension-paragraph";

/** Inline markers our own extensions add on top of CommonMark: escape when they would open. */
export function escapeInlineExtras(text: string): string {
  return text
    .replace(/\|\|(?=[^\s|])/g, "\\|\\|") // "||x" would open a spoiler; "a || b" is left alone
    .replace(/==(?=[^\s=])/g, "\\=\\="); // "==x" would open a highlight; "a == b" is left alone
}

/**
 * Escapes what CommonMark would read as the start of a block at the beginning
 * of a paragraph line. `line` is already inline-escaped Markdown.
 */
export function escapeLineStart(line: string): string {
  // Leading whitespace is stripped by Markdown (and 4+ spaces make a code block):
  // turn the first one into an entity so the indentation survives as typed.
  const ws = /^[ \t]/.exec(line);
  if (ws) return (ws[0] === "\t" ? "&#9;" : "&#32;") + line.slice(1);
  return line
    .replace(/^(#{1,6})(?=[ \t]|$)/, "\\$1") // ATX heading
    .replace(/^([-+])(?=[ \t]|$)/, "\\$1") // bullet ("*" is already escaped)
    .replace(/^(\d{1,9})([.)])(?=[ \t]|$)/, "$1\\$2") // ordered list
    .replace(/^(=+)[ \t]*$/, (m) => "\\" + m) // setext underline "==="
    .replace(/^-(?=(?:[ \t]*-){2,}[ \t]*$)/, "\\-") // thematic break / setext "---"
    .replace(/^>/, "\\>"); // blockquote (">" is normally entity-encoded already)
}

/** Applies escapeLineStart to every line of a rendered paragraph. */
export function protectParagraph(md: string): string {
  return md
    .split("\n")
    .map((line) => escapeLineStart(line))
    .join("\n");
}

/** Paragraph whose text can never turn into another block on reload. */
export const SafeParagraph = Paragraph.extend({
  renderMarkdown(node, h, ctx) {
    const out: string = this.parent?.(node, h, ctx) ?? "";
    return out ? protectParagraph(out) : out;
  },
});

type Manager = { escapeMarkdownSyntax: (t: string) => string };

/**
 * Adds escapeInlineExtras to the serializer's own text escaping (runs for text
 * outside code only, after the stock escapes). Checked by the round-trip tests:
 * if a Tiptap update renames the method, those tests fail.
 */
export const MarkdownHardening = Extension.create({
  name: "markdownHardening",
  onCreate() {
    patchManager(this.editor);
  },
});

export function patchManager(editor: Editor): void {
  const mgr = (editor as unknown as { markdown?: Manager }).markdown;
  if (!mgr || (mgr as { __nnPatched?: boolean }).__nnPatched) return;
  const original = mgr.escapeMarkdownSyntax.bind(mgr);
  mgr.escapeMarkdownSyntax = (t: string) => escapeInlineExtras(original(t));
  (mgr as { __nnPatched?: boolean }).__nnPatched = true;
}
