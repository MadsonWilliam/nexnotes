import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { listen } from "@tauri-apps/api/event";
import { getHotkeyStatus, hideWindow, shouldHideOnKey, type HotkeyStatus } from "./lib/window";
import { AutoSaver, type SaveStatus } from "./lib/autosave";
import { localDraftStore, type DraftStore } from "./lib/draft";
import { flushDone, notesApi, type NotesApi } from "./lib/notes";
import { startup } from "./lib/startup";
import { deriveTitle, isBlank } from "./lib/title";
import { useAppearance } from "./theme/useAppearance";
import type { AppearanceApi } from "./theme/appearance";
import { appearanceApi as defaultAppearanceApi } from "./theme/appearance";
import { IconButton } from "./ui/controls";
import { openUrl } from "@tauri-apps/plugin-opener";
import type { Editor } from "@tiptap/core";
import { focusEditorNow, NoteEditor, type EditorStats } from "./editor/NoteEditor";

// Loaded only when opened: keeps them (and Radix Dialog/Select) out of memory while the
// window sits hidden all day (performance budget, D-020).
const AppearanceDialog = lazy(() => import("./AppearanceDialog").then((m) => ({ default: m.AppearanceDialog })));
const Showcase = lazy(() => import("./Showcase").then((m) => ({ default: m.Showcase })));
import { Menu } from "./ui/overlays";

/** A dialog, menu or select list is open: Esc belongs to it, not to "hide the window". */
export function overlayIsOpen(doc: Document = document): boolean {
  // [data-nn-popup]: the "/" menu (closes itself on Esc). The formatting bar is not
  // counted: it is only visible while text is selected and Esc should still hide.
  return doc.querySelector('[role="dialog"], [data-radix-popper-content-wrapper], .nn-popup-host') !== null;
}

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

type Props = { api?: NotesApi; drafts?: DraftStore; appearanceApi?: AppearanceApi };

/** Plain text area with autosave (E02) in the design system (E03). The rich editor arrives in M1. */
export default function App({ api = notesApi, drafts: draftsProp, appearanceApi = defaultAppearanceApi }: Props) {
  const drafts = useMemo(() => draftsProp ?? localDraftStore(), [draftsProp]);
  const look = useAppearance(appearanceApi);
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [showcaseOpen, setShowcaseOpen] = useState(false);
  const [text, setText] = useState("");
  /** Markdown handed to the editor when a note is (re)loaded. */
  const [loaded, setLoaded] = useState<{ key: string; markdown: string; storedBody: string | null } | null>(null);
  const [stats, setStats] = useState<EditorStats>({ chars: 0, words: 0 });
  const [ready, setReady] = useState(false);
  const [status, setStatus] = useState<SaveStatus>({ kind: "idle" });
  const [notices, setNotices] = useState<string[]>([]);
  const [hotkey, setHotkey] = useState<HotkeyStatus | null>(null);
  const editorRef = useRef<Editor | null>(null);
  const onEditor = useCallback((e: Editor | null) => {
    editorRef.current = e;
  }, []);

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
      // storedBody = what will be stored when the editor first saves: the note's body,
      // or the recovered draft (saved right below). Both get kept if the editor rewrites them.
      setLoaded({ key: s.note?.id ?? s.detachedNoteId ?? "nova", markdown: s.text, storedBody: s.recovered ? s.text : (s.note?.body ?? null) });
      setNotices((n) => [...n, ...s.notices]);
      if (s.recovered) {
        // The recovered text replaces what is stored: keep the stored text first.
        if (s.note) saver.preserveOriginal(s.note.body);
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
      // A dialog/menu takes its own Esc (closes itself); only a bare Esc hides the window.
      if (shouldHideOnKey(e) && !overlayIsOpen()) {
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
          const ed = editorRef.current;
          if (ed && !ed.view.hasFocus()) focusEditorNow(ed);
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
        <Menu
          label="Mais ações"
          items={[
            { label: "Aparência", icon: "palette", onSelect: () => setAppearanceOpen(true) },
            { label: "Componentes (vitrine)", icon: "grid", onSelect: () => setShowcaseOpen(true) },
          ]}
        />
        <span className="bar-title" data-tauri-drag-region>
          {title}
        </span>
        <IconButton icon="close" label="Esconder (Esc)" onClick={saveThenHide} />
      </header>
      <Suspense fallback={null}>
        {appearanceOpen && (
          <AppearanceDialog
            open
            onOpenChange={setAppearanceOpen}
            look={look}
            onShowcase={() => {
              setAppearanceOpen(false);
              setShowcaseOpen(true);
            }}
          />
        )}
        {showcaseOpen && <Showcase open onOpenChange={setShowcaseOpen} look={look} />}
      </Suspense>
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
      {loaded ? (
        <NoteEditor
          noteKey={loaded.key}
          markdown={loaded.markdown}
          editable={ready}
          onChange={onChange}
          onLoaded={(identical, raw) => {
            if (identical || loaded.storedBody === null) return;
            // M1 safety net: the editor would rewrite this stored text: keep it first, and say so.
            saver.preserveOriginal(loaded.storedBody);
            setNotices((n) => [
              ...n,
              raw
                ? "Esta nota tem uma formatação que o editor não conseguiu montar: ela foi aberta como texto puro, sem perder nada."
                : "Esta nota tem partes que o editor mostra de outro jeito (por exemplo tabelas, imagens ou HTML). O texto original fica guardado antes da primeira alteração.",
            ]);
          }}
          onSerializeError={(message) =>
            setNotices((n) => (n.some((x) => x.startsWith("Não foi possível converter")) ? n : [...n, `Não foi possível converter a nota para salvar (${message}). O último texto salvo continua guardado.`]))
          }
          onStats={setStats}
          onOpenLink={(href) => void openUrl(href).catch(() => setNotices((n) => [...n, `Não foi possível abrir ${href}.`]))}
          onEditor={onEditor}
        />
      ) : (
        <div className="nn-editor-wrap" aria-busy="true">
          <p className="nn-editor nn-muted">Abrindo…</p>
        </div>
      )}
      <footer className="foot">
        <span>
          {stats.chars} caracteres · {stats.words} palavras
        </span>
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
