import { Mark, mergeAttributes } from "@tiptap/core";
import Link from "@tiptap/extension-link";

/**
 * Link that writes a bare URL back as a bare URL ("https://x.com"), instead of
 * the stock "[https://x.com](https://x.com)": notes keep looking like what was typed.
 */
export const NoteLink = Link.extend({
  // Marks are rendered as opening + placeholder + closing; the real covered text
  // only arrives in ctx.meta.markText (read in @tiptap/markdown 3.35.2).
  renderMarkdown(node, h, ctx) {
    const href: string = node.attrs?.href ?? "";
    const title: string = node.attrs?.title ?? "";
    const inner = h.renderChildren(node);
    // Bare URL only when its text needs no escaping: the text part IS escaped by the
    // serializer ("a_b" -> "a\_b"), which would corrupt a bare URL. In brackets the
    // href stays intact.
    if (!title && ctx?.meta?.markText === href && !/[_*&<>\\[\]`~|=()\s]/.test(href)) return inner;
    // Spaces and parentheses would end the (...) early: CommonMark's <...> form keeps
    // the address byte for byte (review L4). "<", ">" and line breaks are encoded.
    const needsAngle = /[\s()]/.test(href);
    const safe = needsAngle ? `<${href.replace(/</g, "%3C").replace(/>/g, "%3E").replace(/\n/g, "%0A")}>` : href;
    return title ? `[${inner}](${safe} "${title.replace(/"/g, '\\"')}")` : `[${inner}](${safe})`;
  },
}).configure({
  openOnClick: false, // Ctrl+click opens (see NoteEditor), plain click edits
  autolink: true,
  linkOnPaste: true,
  defaultProtocol: "https",
  // Only web and mail links become links: no javascript:, file: etc.
  isAllowedUri: (url, ctx) => /^(https?:|mailto:)/i.test(url) && ctx.defaultValidate(url),
  HTMLAttributes: { rel: "noopener noreferrer nofollow", target: null },
});

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    spoiler: {
      toggleSpoiler: () => ReturnType;
    };
  }
}

/** Spoiler: `||texto||` (Discord syntax, D-009). Blurred until hovered or selected. */
export const Spoiler = Mark.create({
  name: "spoiler",
  inclusive: false,
  // Higher than bold/italic (100): the spoiler wraps them, so "||**x**||" stays as typed.
  priority: 110,

  parseHTML() {
    return [{ tag: "span[data-spoiler]" }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["span", mergeAttributes(HTMLAttributes, { "data-spoiler": "", class: "nn-spoiler", title: "Spoiler" }), 0];
  },

  addCommands() {
    return {
      toggleSpoiler:
        () =>
        ({ commands }) =>
          commands.toggleMark(this.name),
    };
  },

  addKeyboardShortcuts() {
    return { "Mod-Shift-s": () => this.editor.commands.toggleSpoiler() };
  },

  markdownTokenizer: {
    name: "spoiler",
    level: "inline",
    start: (src: string) => src.indexOf("||"),
    tokenize(src, _tokens, lexer) {
      // Inside: anything but a line break or "||"; single "|" and escaped "\|" are fine
      // (a password like "abc|123" kept its spoiler only after the M1 review, M2).
      const m = /^\|\|(?!\s)((?:\\.|[^|\n\\]|\|(?!\|))*?(?:\\.|[^\s|\\]))\|\|/.exec(src);
      if (!m) return undefined;
      return { type: "spoiler", raw: m[0], text: m[1], tokens: lexer.inlineTokens(m[1]) };
    },
  },

  parseMarkdown(token, h) {
    return h.applyMark("spoiler", h.parseInline(token.tokens || []));
  },

  renderMarkdown(node, h) {
    return `||${h.renderChildren(node)}||`;
  },
});
