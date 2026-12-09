import CodeBlockLowlight from "@tiptap/extension-code-block-lowlight";
import { NodeViewContent, NodeViewWrapper, ReactNodeViewRenderer, type ReactNodeViewProps } from "@tiptap/react";
import * as RMenu from "@radix-ui/react-dropdown-menu";
import { createLowlight } from "lowlight";
import bash from "highlight.js/lib/languages/bash";
import csharp from "highlight.js/lib/languages/csharp";
import go from "highlight.js/lib/languages/go";
import javascript from "highlight.js/lib/languages/javascript";
import json from "highlight.js/lib/languages/json";
import powershell from "highlight.js/lib/languages/powershell";
import python from "highlight.js/lib/languages/python";
import sql from "highlight.js/lib/languages/sql";
import typescript from "highlight.js/lib/languages/typescript";
import yaml from "highlight.js/lib/languages/yaml";
import { useState } from "react";
import { Icon } from "../ui/Icon";

/** Only the languages the owner uses (lightness: no 190-language bundle). */
export const LANGUAGES: { id: string; label: string }[] = [
  { id: "powershell", label: "PowerShell" },
  { id: "bash", label: "Bash" },
  { id: "sql", label: "SQL" },
  { id: "json", label: "JSON" },
  { id: "javascript", label: "JavaScript" },
  { id: "typescript", label: "TypeScript" },
  { id: "python", label: "Python" },
  { id: "yaml", label: "YAML" },
  { id: "csharp", label: "C#" },
  { id: "go", label: "Go" },
];

export const lowlight = createLowlight({ bash, csharp, go, javascript, json, powershell, python, sql, typescript, yaml });

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

function CodeBlockView({ node, updateAttributes, editor }: ReactNodeViewProps) {
  const [copied, setCopied] = useState<"ok" | "fail" | null>(null);
  const language: string | null = node.attrs.language ?? null;
  const label = LANGUAGES.find((l) => l.id === language)?.label ?? (language || "Texto");

  const copy = async () => {
    const ok = await copyText(node.textContent);
    setCopied(ok ? "ok" : "fail");
    setTimeout(() => setCopied(null), 1500);
  };

  return (
    <NodeViewWrapper className="nn-code">
      <div className="nn-code-bar" contentEditable={false}>
        <RMenu.Root>
          <RMenu.Trigger className="nn-code-lang" disabled={!editor.isEditable} aria-label={`Linguagem: ${label}`}>
            {label}
            <Icon name="chevronDown" size={12} />
          </RMenu.Trigger>
          <RMenu.Portal>
            <RMenu.Content className="nn-menu" sideOffset={4} align="start">
              {[{ id: "", label: "Texto" }, ...LANGUAGES].map((l) => (
                <RMenu.Item key={l.id} className="nn-menu-item" onSelect={() => updateAttributes({ language: l.id || null })}>
                  <span className="nn-menu-label">{l.label}</span>
                  {(language ?? "") === l.id && <Icon name="check" size={14} />}
                </RMenu.Item>
              ))}
            </RMenu.Content>
          </RMenu.Portal>
        </RMenu.Root>
        <button type="button" className="nn-code-copy" onClick={() => void copy()} aria-label="Copiar código" title="Copiar código (Ctrl+Shift+C)">
          <Icon name={copied === "ok" ? "check" : "copy"} size={13} />
          {copied === "ok" ? "Copiado" : copied === "fail" ? "Não copiou" : "Copiar"}
        </button>
      </div>
      <pre>
        {/* Line numbers (Settings > Editor): shown by CSS only when on. */}
        <span className="nn-code-lines" contentEditable={false} aria-hidden="true">
          {lineNumbers(node.textContent)}
        </span>
        <NodeViewContent<"code"> as="code" className={language ? `language-${language}` : undefined} />
      </pre>
    </NodeViewWrapper>
  );
}

/** "1\n2\n3" for a 3-line block (a trailing newline counts as a line, like the editor shows). */
export function lineNumbers(code: string): string {
  const n = code.split("\n").length;
  return Array.from({ length: n }, (_, i) => i + 1).join("\n");
}

/**
 * Fence longer than any backtick run inside the code (CommonMark rule). The stock
 * renderer always used ``` and code containing ``` broke a little more on every
 * save (M1 review, H2).
 */
export function fenceFor(code: string): string {
  const longest = Math.max(0, ...Array.from(code.matchAll(/`+/g), (m) => m[0].length));
  return "`".repeat(Math.max(3, longest + 1));
}

export const CodeBlock = CodeBlockLowlight.extend({
  renderMarkdown(node) {
    const code = (node.content ?? []).map((c: { text?: string }) => c.text ?? "").join("");
    const fence = fenceFor(code);
    return `${fence}${node.attrs?.language ?? ""}\n${code}\n${fence}`;
  },
  addNodeView() {
    return ReactNodeViewRenderer(CodeBlockView);
  },
  addKeyboardShortcuts() {
    return {
      ...this.parent?.(),
      // Copy the code block the cursor is in.
      "Mod-Shift-c": () => {
        const { $from } = this.editor.state.selection;
        for (let d = $from.depth; d >= 0; d--) {
          const n = $from.node(d);
          if (n.type.name === this.name) {
            void copyText(n.textContent);
            return true;
          }
        }
        return false;
      },
    };
  },
}).configure({ lowlight, defaultLanguage: null, HTMLAttributes: { spellcheck: "false" } });
