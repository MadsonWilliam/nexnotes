import { Extension, type Editor, type Range } from "@tiptap/core";
import { ReactRenderer } from "@tiptap/react";
import Suggestion, { type SuggestionKeyDownProps, type SuggestionProps } from "@tiptap/suggestion";
import { computePosition, flip, offset, shift, size } from "@floating-ui/dom";
import { forwardRef, useEffect, useImperativeHandle, useState } from "react";

export type SlashItem = {
  title: string;
  hint: string;
  /** Extra words the filter matches (no accents needed). */
  keywords: string;
  run: (editor: Editor, range: Range) => void;
};

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

function now(kind: "data" | "hora"): string {
  const d = new Date();
  return kind === "data"
    ? d.toLocaleDateString("pt-BR")
    : d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}

export const SLASH_ITEMS: SlashItem[] = [
  { title: "Código", hint: "```", keywords: "codigo code script bloco powershell", run: (e, r) => e.chain().focus().deleteRange(r).setCodeBlock({ language: "powershell" }).run() },
  { title: "Tarefas", hint: "[ ]", keywords: "tarefa todo checklist check", run: (e, r) => e.chain().focus().deleteRange(r).toggleTaskList().run() },
  { title: "Spoiler", hint: "||", keywords: "spoiler ocultar esconder senha", run: (e, r) => e.chain().focus().deleteRange(r).toggleSpoiler().run() },
  { title: "Marca-texto", hint: "==", keywords: "marcar destacar highlight", run: (e, r) => e.chain().focus().deleteRange(r).toggleHighlight().run() },
  { title: "Código na linha", hint: "`", keywords: "inline codigo", run: (e, r) => e.chain().focus().deleteRange(r).toggleCode().run() },
  { title: "Título 1", hint: "#", keywords: "titulo h1 heading", run: (e, r) => e.chain().focus().deleteRange(r).setHeading({ level: 1 }).run() },
  { title: "Título 2", hint: "##", keywords: "titulo h2 subtitulo", run: (e, r) => e.chain().focus().deleteRange(r).setHeading({ level: 2 }).run() },
  { title: "Título 3", hint: "###", keywords: "titulo h3", run: (e, r) => e.chain().focus().deleteRange(r).setHeading({ level: 3 }).run() },
  { title: "Lista", hint: "-", keywords: "lista bullet marcadores", run: (e, r) => e.chain().focus().deleteRange(r).toggleBulletList().run() },
  { title: "Lista numerada", hint: "1.", keywords: "numerada ordenada numero", run: (e, r) => e.chain().focus().deleteRange(r).toggleOrderedList().run() },
  { title: "Citação", hint: ">", keywords: "citacao quote", run: (e, r) => e.chain().focus().deleteRange(r).toggleBlockquote().run() },
  { title: "Aviso: nota", hint: "[!NOTE]", keywords: "aviso nota info callout", run: (e, r) => e.chain().focus().deleteRange(r).setCallout("NOTE").run() },
  { title: "Aviso: atenção", hint: "[!WARNING]", keywords: "aviso atencao cuidado warning callout", run: (e, r) => e.chain().focus().deleteRange(r).setCallout("WARNING").run() },
  { title: "Divisor", hint: "---", keywords: "divisor linha separador", run: (e, r) => e.chain().focus().deleteRange(r).setHorizontalRule().run() },
  { title: "Data de hoje", hint: "", keywords: "data hoje dia", run: (e, r) => e.chain().focus().deleteRange(r).insertContent(now("data")).run() },
  { title: "Hora agora", hint: "", keywords: "hora agora", run: (e, r) => e.chain().focus().deleteRange(r).insertContent(now("hora")).run() },
];

export function filterSlash(query: string, items: SlashItem[] = SLASH_ITEMS): SlashItem[] {
  const q = fold(query.trim());
  if (!q) return items;
  return items.filter((i) => fold(`${i.title} ${i.keywords}`).includes(q));
}

type ListHandle = { onKeyDown: (p: SuggestionKeyDownProps) => boolean };

const SlashList = forwardRef<ListHandle, SuggestionProps<SlashItem>>(function SlashList({ items, command }, ref) {
  const [index, setIndex] = useState(0);
  // A new filter result starts at the top.
  const [lastItems, setLastItems] = useState(items);
  if (items !== lastItems) {
    setLastItems(items);
    setIndex(0);
  }

  useImperativeHandle(ref, () => ({
    onKeyDown: ({ event }) => {
      if (!items.length) return false;
      if (event.key === "ArrowDown") {
        setIndex((i) => (i + 1) % items.length);
        return true;
      }
      if (event.key === "ArrowUp") {
        setIndex((i) => (i - 1 + items.length) % items.length);
        return true;
      }
      if (event.key === "Enter" || event.key === "Tab") {
        command(items[index]);
        return true;
      }
      return false;
    },
  }));

  useEffect(() => {
    document.getElementById(`nn-slash-${index}`)?.scrollIntoView?.({ block: "nearest" });
  }, [index]);

  if (!items.length) {
    return (
      <div className="nn-menu nn-slash" data-nn-popup="">
        <div className="nn-menu-item nn-muted">Nenhum comando</div>
      </div>
    );
  }
  return (
    <div className="nn-menu nn-slash" role="listbox" aria-label="Comandos" data-nn-popup="">
      {items.map((it, i) => (
        <div
          key={it.title}
          id={`nn-slash-${i}`}
          role="option"
          aria-selected={i === index}
          className="nn-menu-item"
          data-highlighted={i === index ? "" : undefined}
          onMouseDown={(e) => {
            e.preventDefault(); // keep the editor focused
            command(it);
          }}
          onMouseEnter={() => setIndex(i)}
        >
          <span className="nn-menu-label">{it.title}</span>
          {it.hint && <span className="nn-menu-shortcut">{it.hint}</span>}
        </div>
      ))}
    </div>
  );
});

export function place(el: HTMLElement, rect: (() => DOMRect | null) | null | undefined) {
  const r = rect?.();
  if (!r) return;
  const virtual = { getBoundingClientRect: () => r };
  // The host is position: fixed (.nn-popup-host), so the math must be "fixed" too:
  // with the default "absolute" the menu landed far from the "/" (seen in the M1 print).
  void computePosition(virtual, el, {
    strategy: "fixed",
    placement: "bottom-start",
    // Near the bottom of the window the menu opens upwards, and in a short window it
    // shrinks to the space there is (v1.1.1: it was cut off at the end of the note).
    middleware: [
      offset(6),
      flip({ padding: 8, fallbackStrategy: "bestFit" }),
      shift({ padding: 8 }),
      size({
        padding: 8,
        apply({ availableHeight }) {
          el.style.setProperty("--nn-popup-max", `${Math.max(96, Math.min(280, Math.floor(availableHeight)))}px`);
        },
      }),
    ],
  }).then(
    ({ x, y }) => {
      el.style.left = `${x}px`;
      el.style.top = `${y}px`;
    },
  );
}

/** "/" command menu (Tiptap Suggestion). Escape closes it, never the window. */
export const SlashCommands = Extension.create({
  name: "slashCommands",
  addProseMirrorPlugins() {
    return [
      Suggestion<SlashItem>({
        editor: this.editor,
        char: "/",
        items: ({ query }) => filterSlash(query),
        command: ({ editor, range, props }) => props.run(editor, range),
        render: () => {
          let renderer: ReactRenderer<ListHandle, SuggestionProps<SlashItem>> | null = null;
          let host: HTMLDivElement | null = null;
          return {
            onStart: (props) => {
              renderer = new ReactRenderer(SlashList, { props, editor: props.editor });
              host = document.createElement("div");
              host.className = "nn-popup-host";
              host.setAttribute("data-nn-popup", "");
              host.appendChild(renderer.element);
              document.body.appendChild(host);
              place(host, props.clientRect);
              // React draws the list a moment later: place again with its real size,
              // or the "does it fit below?" check sees an empty box.
              const h = host;
              requestAnimationFrame(() => h.isConnected && place(h, props.clientRect));
            },
            onUpdate: (props) => {
              renderer?.updateProps(props);
              if (host) place(host, props.clientRect);
            },
            onKeyDown: (props) => {
              if (props.event.key === "Escape") {
                host?.remove();
                host = null;
                return true;
              }
              return renderer?.ref?.onKeyDown(props) ?? false;
            },
            onExit: () => {
              host?.remove();
              host = null;
              renderer?.destroy();
              renderer = null;
            },
          };
        },
      }),
    ];
  },
});
