import { useEffect, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { getHotkeyStatus, hideWindow, shouldHideOnKey, type HotkeyStatus } from "./lib/window";

/** Provisional E01 screen: drag bar + plain text area. Saving arrives in E02, the editor in M1. */
export default function App() {
  const [text, setText] = useState("");
  const [hotkey, setHotkey] = useState<HotkeyStatus | null>(null);
  const areaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    getHotkeyStatus()
      .then(setHotkey)
      .catch(() => setHotkey(null));
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (shouldHideOnKey(e)) {
        e.preventDefault();
        void hideWindow();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Every time the window gets focus (Alt + /), the cursor is ready to type.
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let disposed = false;
    getCurrentWindow()
      .onFocusChanged(({ payload: focused }) => {
        if (focused) areaRef.current?.focus();
      })
      .then((fn) => {
        if (disposed) fn();
        else unlisten = fn;
      })
      .catch(() => {
        /* outside Tauri (tests): nothing to listen to */
      });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  const title = text.split("\n", 1)[0].trim() || "Nova nota";

  return (
    <div className="shell">
      <header className="bar" data-tauri-drag-region>
        <span className="bar-title" data-tauri-drag-region>
          {title}
        </span>
        <button type="button" className="bar-close" aria-label="Esconder (Esc)" title="Esconder (Esc)" onClick={() => void hideWindow()}>
          ✕
        </button>
      </header>
      {hotkey?.error && (
        <div className="notice" role="alert">
          {hotkey.error}
        </div>
      )}
      <textarea
        ref={areaRef}
        className="editor"
        aria-label="Texto da nota"
        placeholder="Comece a escrever… a primeira linha é o título."
        value={text}
        onChange={(e) => setText(e.target.value)}
        autoFocus
        spellCheck
      />
      <footer className="foot">{text.length} caracteres</footer>
    </div>
  );
}
