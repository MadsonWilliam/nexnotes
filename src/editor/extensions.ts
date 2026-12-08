import type { AnyExtension } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { Markdown } from "@tiptap/markdown";
import { TaskList } from "@tiptap/extension-task-list";
import { TaskItem } from "@tiptap/extension-task-item";
import Highlight from "@tiptap/extension-highlight";
import { NoteLink, Spoiler } from "./marks";
import { Callout } from "./callout";
import { CodeBlock } from "./codeblock";

/**
 * Everything that defines the document and its Markdown. Shared by the editor
 * and by the round-trip tests, so the tests check exactly what the app saves.
 */
export function baseExtensions(): AnyExtension[] {
  return [
    StarterKit.configure({
      codeBlock: false, // replaced by the highlighted one with a copy button
      link: false, // replaced by NoteLink (bare URLs stay bare)
      underline: false, // no Markdown syntax: would not survive a save
      heading: { levels: [1, 2, 3] },
    }),
    CodeBlock,
    NoteLink,
    Spoiler,
    Highlight,
    TaskList,
    TaskItem.configure({ nested: true }),
    Callout,
    Markdown.configure({ markedOptions: { gfm: true } }),
  ];
}
