import { Node, mergeAttributes } from "@tiptap/core";

export const CALLOUT_KINDS = ["NOTE", "TIP", "IMPORTANT", "WARNING", "CAUTION"] as const;
export type CalloutKind = (typeof CALLOUT_KINDS)[number];

export const CALLOUT_LABELS: Record<CalloutKind, string> = {
  NOTE: "Nota",
  TIP: "Dica",
  IMPORTANT: "Importante",
  WARNING: "Atenção",
  CAUTION: "Perigo",
};

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    callout: {
      setCallout: (kind: CalloutKind) => ReturnType;
    };
  }
}

/** Any other value (pasted HTML, bad data) becomes NOTE: never "[!BOGUS]" (review L3). */
export function toKind(v: unknown): CalloutKind {
  const k = String(v ?? "").toUpperCase();
  return (CALLOUT_KINDS as readonly string[]).includes(k) ? (k as CalloutKind) : "NOTE";
}

const HEADER =/^> ?\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][ \t]*(?:\n|$)/i;

/**
 * Callout box in GitHub syntax (D-009): `> [!NOTE]` followed by `> ` lines.
 * Without this, the stock blockquote escapes the marker to `\[!NOTE\]`.
 */
export const Callout = Node.create({
  name: "callout",
  group: "block",
  content: "block+",
  defining: true,

  addAttributes() {
    return {
      kind: {
        default: "NOTE" as CalloutKind,
        parseHTML: (el) => toKind(el.getAttribute("data-callout")),
        renderHTML: (attrs) => ({ "data-callout": attrs.kind }),
      },
    };
  },

  parseHTML() {
    return [{ tag: "div[data-callout]" }];
  },

  renderHTML({ HTMLAttributes, node }) {
    const kind = (node.attrs.kind as CalloutKind) ?? "NOTE";
    return [
      "div",
      mergeAttributes(HTMLAttributes, { class: "nn-callout", role: "note", "data-label": CALLOUT_LABELS[kind] ?? "Nota" }),
      0,
    ];
  },

  addCommands() {
    return {
      setCallout:
        (kind) =>
        ({ commands }) =>
          commands.wrapIn(this.name, { kind }),
    };
  },

  markdownTokenizer: {
    name: "callout",
    level: "block",
    // Only within the current paragraph: marked calls this for every block, so a
    // search over the whole rest of the document made parsing quadratic (M1 perf).
    start: (src: string) => {
      const end = src.indexOf("\n\n");
      const scope = end < 0 ? src.slice(0, 4096) : src.slice(0, end);
      return scope.search(/^> ?\[!/m);
    },
    tokenize(src, _tokens, lexer) {
      const head = HEADER.exec(src);
      if (!head) return undefined;
      let rest = src.slice(head[0].length);
      const lines: string[] = [];
      let raw = head[0];
      // Body: the following lines that start with ">".
      while (rest.length > 0) {
        const m = /^>[^\n]*(?:\n|$)/.exec(rest);
        if (!m) break;
        raw += m[0];
        lines.push(m[0].replace(/^> ?/, "").replace(/\n$/, ""));
        rest = rest.slice(m[0].length);
      }
      const inner = lines.join("\n");
      return {
        type: "callout",
        raw,
        kind: head[1].toUpperCase(),
        tokens: inner.trim() ? lexer.blockTokens(inner) : [],
      };
    },
  },

  parseMarkdown(token, h) {
    const parsed = h.parseChildren(token.tokens || []);
    // Inside a tight list, marked hands inline tokens: group them into paragraphs,
    // or the document is invalid and edits inside it throw (review M1).
    const blocks: typeof parsed = [];
    let inline: typeof parsed = [];
    const flush = () => {
      if (inline.length) blocks.push(h.createNode("paragraph", {}, inline));
      inline = [];
    };
    for (const child of parsed) {
      if (child.type === "text" || child.type === "hardBreak") inline.push(child);
      else {
        flush();
        blocks.push(child);
      }
    }
    flush();
    return h.createNode("callout", { kind: toKind(token.kind) }, blocks.length ? blocks : [h.createNode("paragraph")]);
  },

  renderMarkdown(node, h) {
    const kind = toKind(node.attrs?.kind);
    const inner = h.renderChildren(node.content ?? [], "\n\n").replace(/\n+$/, "");
    const body = inner
      .split("\n")
      .map((l: string) => (l ? `> ${l}` : ">"))
      .join("\n");
    return `> [!${kind}]\n${body}`;
  },
});
