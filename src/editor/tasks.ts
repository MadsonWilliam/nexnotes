import { TaskList } from "@tiptap/extension-task-list";
import { TaskItem } from "@tiptap/extension-task-item";
import type { MarkdownTokenizer } from "@tiptap/core";

/** A task-list line starts here (same pattern the library's own `start` uses). */
const TASK_START = /^\s*[-+*]\s+\[[ xX]\]\s+/;

const stock = TaskList.config.markdownTokenizer as MarkdownTokenizer;

/**
 * The stock task-list tokenizer (@tiptap/extension-list 3.35.2) does its work on
 * the whole remaining document before deciding it is not a task list, and marked
 * calls it at every block: opening a large note was quadratic (400 KB: 1.7 s,
 * 1 MB: ~37 s in tests). A cheap check on the first line first keeps it linear.
 */
export const FastTaskList = TaskList.extend({
  markdownTokenizer: {
    ...stock,
    tokenize(src, tokens, lexer) {
      if (!TASK_START.test(src.slice(0, 512))) return undefined;
      return stock.tokenize(src, tokens, lexer);
    },
  },
});

export const NoteTaskItem = TaskItem.configure({ nested: true });
