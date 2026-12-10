import { Extension } from "@tiptap/core";
import { Plugin } from "@tiptap/pm/state";
import { headingFromKey } from "../lib/textsize";

/**
 * Ctrl + Shift + 1/2/3 turns the line (or the selected lines) into a large,
 * medium or small heading; the same keys again turn it back into text.
 * Tiptap's own Ctrl + Alt + 1..6 does not work on ABNT2: Ctrl + Alt is AltGr there.
 */
export const HeadingKeys = Extension.create({
  name: "headingKeys",
  addProseMirrorPlugins() {
    const editor = this.editor;
    return [
      new Plugin({
        props: {
          handleKeyDown: (_view, event) => {
            const level = headingFromKey(event);
            if (!level || !editor.isEditable) return false;
            event.preventDefault();
            editor.chain().focus().toggleHeading({ level }).run();
            return true;
          },
        },
      }),
    ];
  },
});
