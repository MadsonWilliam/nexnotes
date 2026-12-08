import type { Editor } from "@tiptap/core";

/**
 * The Beta serializer appends "\n\n" after a final block (list, quote, code).
 * Keep the ending the text had; a new note gets no trailing newlines.
 */
export function normalizeOut(out: string, original: string | null): string {
  const body = out.replace(/\n+$/, "");
  const ending = original?.match(/\n*$/)?.[0] ?? "";
  return body + ending;
}

/** Line endings the serializer cannot keep: compare after folding them. */
function foldEol(s: string): string {
  return s.replace(/\r\n?/g, "\n");
}

export function getMarkdown(editor: Editor, original: string | null): string {
  return normalizeOut(editor.getMarkdown(), original);
}

/**
 * True when loading `md` into the editor and writing it back gives the same
 * text (line endings aside). When false, the stored original must be kept as a
 * version before the first save (M1 safety net).
 */
export function roundTripsIdentically(editor: Editor, md: string): boolean {
  return foldEol(getMarkdown(editor, md)) === foldEol(md);
}
