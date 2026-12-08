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

const HEADER = /^> ?\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][ \t]*(?:\n|$)/i;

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
        parseHTML: (el) => (el.getAttribute("data-callout") ?? "NOTE").toUpperCase(),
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
    start: (src: string) => {
      const i = src.search(/^> ?\[!/m);
      return i < 0 ? -1 : i;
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
    const children = h.parseChildren(token.tokens || []);
    return h.createNode("callout", { kind: token.kind }, children.length ? children : [h.createNode("paragraph")]);
  },

  renderMarkdown(node, h) {
    const kind = node.attrs?.kind ?? "NOTE";
    const inner = h.renderChildren(node.content ?? [], "\n\n").replace(/\n+$/, "");
    const body = inner
      .split("\n")
      .map((l: string) => (l ? `> ${l}` : ">"))
      .join("\n");
    return `> [!${kind}]\n${body}`;
  },
});
