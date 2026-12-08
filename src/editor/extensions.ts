import type { AnyExtension } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { Markdown } from "@tiptap/markdown";
import Highlight from "@tiptap/extension-highlight";
import { NoteLink, Spoiler } from "./marks";
import { Callout } from "./callout";
import { CodeBlock } from "./codeblock";
import { MarkdownHardening, SafeParagraph } from "./hardening";
import { FastTaskList, NoteTaskItem } from "./tasks";

/**
 * Everything that defines the document and its Markdown. Shared by the editor
 * and by the round-trip tests, so the tests check exactly what the app saves.
 */
export function baseExtensions(): AnyExtension[] {
  return [
    StarterKit.configure({
      paragraph: false, // replaced by SafeParagraph (text never turns into another block)
      codeBlock: false, // replaced by the highlighted one with a copy button
      link: false, // replaced by NoteLink (bare URLs stay bare)
      underline: false, // no Markdown syntax: would not survive a save
      heading: { levels: [1, 2, 3, 4, 5, 6] }, // all six: "####" must not lose its heading
    }),
    SafeParagraph,
    CodeBlock,
    NoteLink,
    Spoiler,
    Highlight,
    FastTaskList,
    NoteTaskItem,
    Callout,
    Markdown.configure({ markedOptions: { gfm: true } }),
    MarkdownHardening,
  ];
}
