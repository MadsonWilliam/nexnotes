import { useEffect, useLayoutEffect, useRef } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import type { Editor } from "@tiptap/core";
import { Placeholder } from "@tiptap/extensions/placeholder";
import { baseExtensions } from "./extensions";
import { SlashCommands } from "./slash";
import { HeadingKeys } from "./headingkeys";
import { BubbleBar } from "./BubbleBar";
import { getMarkdown, roundTripsIdentically } from "./markdown";

export type EditorStats = { chars: number; words: number };

type Props = {
  /** Changes when another note is loaded (or a new one starts). */
  noteKey: string;
  /** Stored Markdown of that note ("" for a new one). */
  markdown: string;
  editable: boolean;
  /** Settings > Editor (M3); on by default. */
  spellcheck?: boolean;
  onChange: (markdown: string) => void;
  /**
   * After loading: does the stored text survive the editor unchanged?
   * `raw`: the Markdown could not be shown as a valid document and was opened as
   * plain text in a code block (nothing is lost; the original is kept on edit).
   */
  onLoaded?: (identical: boolean, raw: boolean) => void;
  /** Converting to Markdown failed: nothing was handed to the saver. */
  onSerializeError?: (message: string) => void;
  onStats?: (s: EditorStats) => void;
  onOpenLink?: (href: string) => void;
  onEditor?: (e: Editor | null) => void;
};

/** Strips styling from HTML pasted from web pages (colors, fonts, classes). */
export function cleanPastedHtml(html: string): string {
  try {
    const doc = new DOMParser().parseFromString(html, "text/html");
    doc.querySelectorAll("style, script, meta, link, title").forEach((n) => n.remove());
    doc.body.querySelectorAll("*").forEach((el) => {
      for (const attr of [...el.attributes]) {
        if (!["href", "src", "alt", "data-language", "data-callout", "data-spoiler", "data-checked", "data-type"].includes(attr.name)) {
          el.removeAttribute(attr.name);
        }
      }
    });
    return doc.body.innerHTML;
  } catch {
    return html;
  }
}

/**
 * Puts the keyboard in the editor right now. Tiptap's focus() waits for an
 * animation frame, which WebView2 holds back while the window is hidden or just
 * shown: Alt + / then typing must never type into nowhere (bug found by the e2e).
 */
export function focusEditorNow(editor: Editor, where?: "end"): void {
  if (editor.isDestroyed) return;
  if (where === "end") {
    const end = editor.state.doc.content.size;
    editor.commands.setTextSelection(end);
  }
  editor.view.dom.focus({ preventScroll: true });
}

export function textStats(text: string): EditorStats {
  let surrogates = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff) surrogates++;
  }
  const words = text.trim() ? text.trim().split(/\s+/u).length : 0;
  return { chars: text.length - surrogates, words };
}

/**
 * Loads Markdown into the editor. If the result is not a valid document (a
 * parser edge case), opens the raw text in a code block instead: the note is
 * shown exactly as stored and nothing can be lost (review M1).
 */
export function loadMarkdown(editor: Editor, markdown: string): { raw: boolean } {
  try {
    editor.commands.setContent(markdown, { contentType: "markdown", emitUpdate: false });
    editor.state.doc.check();
    return { raw: false };
  } catch {
    const content = markdown ? [{ type: "text", text: markdown }] : undefined;
    editor.commands.setContent(
      { type: "doc", content: [{ type: "codeBlock", attrs: { language: null }, content }] },
      { emitUpdate: false },
    );
    return { raw: true };
  }
}

export function NoteEditor({ noteKey, markdown, editable, spellcheck = true, onChange, onLoaded, onSerializeError, onStats, onOpenLink, onEditor }: Props) {
  // Callbacks change every render; the editor is created once.
  const cb = useRef({ onChange, onLoaded, onSerializeError, onStats, onOpenLink });
  useLayoutEffect(() => {
    cb.current = { onChange, onLoaded, onSerializeError, onStats, onOpenLink };
  });
  /** The stored text of the loaded note: keeps its line ending on save. */
  const original = useRef<string | null>(null);

  const editor = useEditor({
    immediatelyRender: true,
    shouldRerenderOnTransaction: false,
    // Focused from birth (like the old textarea's autoFocus): when the hidden
    // window comes back, the browser returns the keyboard to the focused element.
    autofocus: "end",
    extensions: [
      ...baseExtensions(),
      SlashCommands,
      HeadingKeys,
      Placeholder.configure({
        placeholder: ({ pos }) => (pos === 0 ? "Título" : "Escreva, ou / para comandos"),
        includeChildren: false,
      }),
    ],
    editorProps: {
      attributes: {
        class: "nn-editor",
        "aria-label": "Texto da nota",
        role: "textbox",
        "aria-multiline": "true",
        // spellcheck: set by the effect below (Settings > Editor), not here, so
        // ProseMirror never resets it on update.
      },
      transformPastedHTML: cleanPastedHtml,
      handleClick: (_view, _pos, event) => {
        // Ctrl+click opens a link; a plain click just places the cursor.
        if (!(event.ctrlKey || event.metaKey)) return false;
        const a = (event.target as HTMLElement | null)?.closest?.("a[href]");
        if (!a) return false;
        cb.current.onOpenLink?.(a.getAttribute("href") ?? "");
        return true;
      },
    },
    onUpdate: ({ editor: e }) => {
      let md: string;
      try {
        md = getMarkdown(e, original.current);
      } catch (err) {
        // Never silent: the screen shows it and the last good text stays saved.
        cb.current.onSerializeError?.(err instanceof Error ? err.message : String(err));
        return;
      }
      cb.current.onChange(md);
      cb.current.onStats?.(textStats(e.getText({ blockSeparator: "\n" })));
    },
  });

  // Load the note. Loading never saves: emitUpdate is off.
  useEffect(() => {
    if (!editor) return;
    original.current = markdown;
    const { raw } = loadMarkdown(editor, markdown);
    cb.current.onLoaded?.(raw ? false : roundTripsIdentically(editor, markdown), raw);
    cb.current.onStats?.(textStats(editor.getText({ blockSeparator: "\n" })));
    // Only a different note reloads; `markdown` changes on every keystroke otherwise.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, noteKey]);

  useEffect(() => {
    if (!editor) return;
    editor.setEditable(editable, false);
    if (editable) focusEditorNow(editor, "end");
  }, [editor, editable]);

  useEffect(() => {
    if (editor && !editor.isDestroyed) editor.view.dom.setAttribute("spellcheck", spellcheck ? "true" : "false");
  }, [editor, spellcheck]);

  useEffect(() => {
    onEditor?.(editor);
    return () => onEditor?.(null);
  }, [editor, onEditor]);

  return (
    <div className="nn-editor-wrap">
      <EditorContent editor={editor} />
      {editor && <BubbleBar editor={editor} />}
    </div>
  );
}
