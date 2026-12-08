import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { listen } from "@tauri-apps/api/event";
import { getHotkeyStatus, hideWindow, shouldHideOnKey, type HotkeyStatus } from "./lib/window";
import { AutoSaver, type SaveStatus } from "./lib/autosave";
import { localDraftStore, type DraftStore } from "./lib/draft";
import { flushDone, notesApi, type NotesApi } from "./lib/notes";
import { startup } from "./lib/startup";
import { deriveTitle, isBlank } from "./lib/title";

const FLUSH_EVENT = "nexnotes://flush";
/** Esc/✕ never wait longer than this before hiding (hiding does not stop the save). */
const HIDE_WAIT_MS = 1500;
/**
 * "Sair" waits up to this for the save; Rust waits a bit longer (QUIT_FLUSH_TIMEOUT = 5 s).
 * The emergency draft is written first, so even a cut-short save loses nothing.
 */
const QUIT_FLUSH_WAIT_MS = 4000;

function withTimeout(p: Promise<void>, ms: number): Promise<void> {
  return Promise.race([p, new Promise<void>((r) => setTimeout(r, ms))]);
}

/** Characters as Rust counts them (Unicode scalar values, not UTF-16 units). */
export function countChars(text: string): number {
  let surrogates = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff) surrogates++;
  }
  return text.length - surrogates;
}

function statusLabel(s: SaveStatus): string {
  switch (s.kind) {
    case "saving":
      return "Salvando…";
    case "saved":
      return "Salvo";
    case "error":
      return s.retrying ? "Não salvo · tentando de novo" : `Não salvo · ${s.message}`;
    default:
      return "";
  }
}

type Props = { api?: NotesApi; drafts?: DraftStore };

/** E02 screen: plain text area with autosave. The rich editor arrives in M1. */
export default function App({ api = notesApi, drafts: draftsProp }: Props) {
  const drafts = useMemo(() => draftsProp ?? localDraftStore(), [draftsProp]);
  const [text, setText] = useState("");
  const [ready, setReady] = useState(false);
  const [status, setStatus] = useState<SaveStatus>({ kind: "idle" });
  const [notices, setNotices] = useState<string[]>([]);
  const [hotkey, setHotkey] = useState<HotkeyStatus | null>(null);
  const areaRef = useRef<HTMLTextAreaElement>(null);

  const saver = useMemo(
    () =>
      new AutoSaver(api, {
        drafts,
        onStatus: setStatus,
        onDiverted: () =>
          setNotices((n) => [...n, "Esta nota mudou em outro lugar ou foi para a Lixeira. Seu texto foi salvo como uma nota nova."]),
      }),
    [api, drafts],
  );

  // Open the last note (re-applying an unsaved emergency draft if there is one).
  useEffect(() => {
    let alive = true;
    void startup(api, drafts).then((s) => {
      if (!alive) return;
      saver.load(s.note, s.detachedNoteId);
      setText(s.text);
      setNotices((n) => [...n, ...s.notices]);
      if (s.recovered) {
        saver.change(s.text);
        void saver.flush();
      }
      setReady(true);
    });
    return () => {
      alive = false;
      saver.dispose();
    };
  }, [api, drafts, saver]);

  useEffect(() => {
    getHotkeyStatus()
      .then(setHotkey)
      .catch(() => setHotkey(null));
  }, []);

  // Bumped whenever the window is shown again: a hide that was still waiting
  // for a save must not hide the window the user just reopened.
  const showSeq = useRef(0);
  const saveThenHide = useCallback(() => {
    const seq = showSeq.current;
    saver.protect();
    void withTimeout(saver.flush(), HIDE_WAIT_MS).then(() => {
      if (showSeq.current === seq) void hideWindow();
    });
  }, [saver]);

  // Esc: save, then hide.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (shouldHideOnKey(e)) {
        e.preventDefault();
        saveThenHide();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [saveThenHide]);

  // Focus in: cursor ready. Focus out (Alt + /, clicking elsewhere, X): save now.
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let disposed = false;
    getCurrentWindow()
      .onFocusChanged(({ payload: focused }) => {
        if (focused) {
          showSeq.current++;
          areaRef.current?.focus();
        } else {
          void saver.flush();
        }
      })
      .then((fn) => {
        if (disposed) fn();
        else unlisten = fn;
      })
      .catch(() => {
        /* outside Tauri (tests) */
      });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [saver]);

  // "Sair" in the tray: Rust waits for this answer before exiting.
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let disposed = false;
    listen(FLUSH_EVENT, () => {
      saver.protect(); // a copy on disk first, whatever happens next
      void withTimeout(saver.flush(), QUIT_FLUSH_WAIT_MS).finally(() => void flushDone());
    })
      .then((fn) => {
        if (disposed) fn();
        else unlisten = fn;
      })
      .catch(() => {
        /* outside Tauri (tests) */
      });
    const onUnload = () => {
      saver.protect();
      void saver.flush();
    };
    window.addEventListener("beforeunload", onUnload);
    return () => {
      disposed = true;
      unlisten?.();
      window.removeEventListener("beforeunload", onUnload);
    };
  }, [saver]);

  const onChange = (value: string) => {
    setText(value);
    saver.change(value);
  };

  const title = isBlank(text) ? "Nova nota" : deriveTitle(text);
  const label = statusLabel(status);

  return (
    <div className="shell">
      <header className="bar" data-tauri-drag-region>
        <span className="bar-title" data-tauri-drag-region>
          {title}
        </span>
        <button
          type="button"
          className="bar-close"
          aria-label="Esconder (Esc)"
          title="Esconder (Esc)"
          onClick={saveThenHide}
        >
          ✕
        </button>
      </header>
      {hotkey?.error && (
        <div className="notice" role="alert">
          {hotkey.error}
        </div>
      )}
      {notices.map((n, i) => (
        <div key={i} className="notice" role="status">
          {n}
          <button type="button" className="notice-close" aria-label="Fechar aviso" onClick={() => setNotices((all) => all.filter((_, j) => j !== i))}>
            ✕
          </button>
        </div>
      ))}
      <textarea
        ref={areaRef}
        className="editor"
        aria-label="Texto da nota"
        placeholder={ready ? "Comece a escrever… a primeira linha é o título." : "Abrindo…"}
        value={text}
        onChange={(e) => onChange(e.target.value)}
        readOnly={!ready}
        autoFocus
        spellCheck
      />
      <footer className="foot">
        <span>{countChars(text)} caracteres</span>
        {label && (
          <span className={`save save-${status.kind}`} role="status" aria-live="polite">
            {" · "}
            {label}
          </span>
        )}
      </footer>
    </div>
  );
}
