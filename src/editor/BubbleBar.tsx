import type { Editor } from "@tiptap/core";
import { BubbleMenu } from "@tiptap/react/menus";
import { useEditorState } from "@tiptap/react";
import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { Icon } from "../ui/Icon";

type Btn = { label: string; mark: string; text: ReactNode; run: (e: Editor) => void; className?: string };

const BUTTONS: Btn[] = [
  { label: "Negrito (Ctrl+B)", mark: "bold", text: "B", className: "nn-b", run: (e) => e.chain().focus().toggleBold().run() },
  { label: "Itálico (Ctrl+I)", mark: "italic", text: "I", className: "nn-i", run: (e) => e.chain().focus().toggleItalic().run() },
  { label: "Riscado (Ctrl+Shift+X)", mark: "strike", text: "S", className: "nn-s", run: (e) => e.chain().focus().toggleStrike().run() },
  { label: "Código (Ctrl+E)", mark: "code", text: "</>", run: (e) => e.chain().focus().toggleCode().run() },
  { label: "Marca-texto (Ctrl+Shift+H)", mark: "highlight", text: "M", className: "nn-mk", run: (e) => e.chain().focus().toggleHighlight().run() },
  { label: "Spoiler (Ctrl+Shift+S)", mark: "spoiler", text: <Icon name="eyeOff" size={14} />, run: (e) => e.chain().focus().toggleSpoiler().run() },
];

/** Formatting bar shown over a text selection. */
export function BubbleBar({ editor }: { editor: Editor }) {
  const [linking, setLinking] = useState(false);
  const [url, setUrl] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const active = useEditorState({
    editor,
    selector: ({ editor: e }) => Object.fromEntries([...BUTTONS.map((b) => [b.mark, e.isActive(b.mark)]), ["link", e.isActive("link")]]),
  });

  const openLink = () => {
    setUrl(editor.getAttributes("link").href ?? "https://");
    setLinking(true);
    setTimeout(() => input.current?.select(), 0);
  };

  const applyLink = (ev: FormEvent) => {
    ev.preventDefault();
    let href = url.trim();
    // "www.x.com" or "x.com/abc": assume https (review L9); mailto/http(s) stay as typed.
    if (href && href !== "https://" && !/^[a-z][a-z0-9+.-]*:/i.test(href)) href = `https://${href}`;
    const chain = editor.chain().focus().extendMarkRange("link");
    if (!href || href === "https://") chain.unsetLink().run();
    else chain.setLink({ href }).run();
    setLinking(false);
  };

  return (
    <BubbleMenu
      editor={editor}
      className="nn-bubble"
      data-nn-popup=""
      shouldShow={({ editor: e, from, to }) => from !== to && !e.isActive("codeBlock")}
    >
      {linking ? (
        <form className="nn-bubble-link" onSubmit={applyLink}>
          <input
            ref={input}
            className="nn-input"
            aria-label="Endereço do link"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                setLinking(false);
                editor.commands.focus();
              }
            }}
          />
          <button type="submit" className="nn-bubble-btn">
            OK
          </button>
        </form>
      ) : (
        <>
          {BUTTONS.map((b) => (
            <button
              key={b.mark}
              type="button"
              className={`nn-bubble-btn ${b.className ?? ""} ${active?.[b.mark] ? "is-on" : ""}`}
              aria-label={b.label}
              aria-pressed={!!active?.[b.mark]}
              title={b.label}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => b.run(editor)}
            >
              {b.text}
            </button>
          ))}
          <button
            type="button"
            className={`nn-bubble-btn ${active?.link ? "is-on" : ""}`}
            aria-label="Link"
            aria-pressed={!!active?.link}
            title="Link"
            onMouseDown={(e) => e.preventDefault()}
            onClick={openLink}
          >
            <Icon name="link" size={14} />
          </button>
        </>
      )}
    </BubbleMenu>
  );
}
