import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { listen } from "@tauri-apps/api/event";
import { getHotkeyStatus, hideWindow, shouldHideOnKey, type HotkeyStatus } from "./lib/window";
import { AutoSaver, type SaveStatus } from "./lib/autosave";
import { localDraftStore, type DraftStore } from "./lib/draft";
import { errorMessage, flushDone, notesApi, organizeApi as defaultOrganizeApi, type Note, type NotesApi, type OrganizeApi } from "./lib/notes";
import { startup } from "./lib/startup";
import { deriveTitle, isBlank } from "./lib/title";
import { back, emptyNav, forget, forward, visit, type NavState } from "./lib/navigation";
import { useAppearance } from "./theme/useAppearance";
import type { AppearanceApi } from "./theme/appearance";
import { appearanceApi as defaultAppearanceApi } from "./theme/appearance";
import { IconButton } from "./ui/controls";
import { Menu } from "./ui/overlays";
import { openUrl } from "@tauri-apps/plugin-opener";
import type { Editor } from "@tiptap/core";
import { focusEditorNow, NoteEditor, type EditorStats } from "./editor/NoteEditor";
import type { Command } from "./CommandPalette";
import type { SettingsTab } from "./SettingsDialog";
import { usePrefs } from "./lib/usePrefs";
import { ACTION_EVENT, prefsApi as defaultPrefsApi, takePendingAction, UNLOAD_EVENT, unloadReady, type PrefsApi } from "./lib/prefs";
import { matches, type Action } from "./lib/keymap";
import { nextFontSize, sizeStepFromKey, sizeStepFromWheel, type SizeStep } from "./lib/textsize";
import { dataApi as defaultDataApi, type DataApi } from "./lib/data";
import { updateApi as defaultUpdateApi, UPDATE_EVENT, type Available, type UpdateApi } from "./lib/update";

// Loaded only when opened: keeps them out of memory while the window sits hidden
// all day (performance budget, D-051).
const SettingsDialog = lazy(() => import("./SettingsDialog").then((m) => ({ default: m.SettingsDialog })));
const Onboarding = lazy(() => import("./Onboarding").then((m) => ({ default: m.Onboarding })));
const Showcase = lazy(() => import("./Showcase").then((m) => ({ default: m.Showcase })));
const SearchDialog = lazy(() => import("./SearchDialog").then((m) => ({ default: m.SearchDialog })));
const CommandPalette = lazy(() => import("./CommandPalette").then((m) => ({ default: m.CommandPalette })));
const TrashDialog = lazy(() => import("./TrashDialog").then((m) => ({ default: m.TrashDialog })));
const HistoryDialog = lazy(() => import("./HistoryDialog").then((m) => ({ default: m.HistoryDialog })));

/** A dialog, menu or select list is open: Esc belongs to it, not to "hide the window". */
export function overlayIsOpen(doc: Document = document): boolean {
  // .nn-popup-host: the "/" menu (closes itself on Esc). The formatting bar is not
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
/** Switching notes waits up to this for the current one to be stored (then refuses). */
const SWITCH_WAIT_MS = 4000;
const CANT_SWITCH =
  "Esta nota ainda não foi salva (veja o aviso no rodapé). Para não perder texto, só dá para trocar de nota depois que ela salvar.";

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

type Loaded = { key: string; markdown: string; storedBody: string | null };
type Dialogs = "settings" | "showcase" | "search" | "commands" | "trash" | "history" | "onboarding" | null;

type Props = {
  api?: NotesApi;
  organize?: OrganizeApi;
  drafts?: DraftStore;
  appearanceApi?: AppearanceApi;
  prefsApi?: PrefsApi;
  dataApi?: DataApi;
  updateApi?: UpdateApi;
  /** Reloads the screen after a restore (tests replace it). */
  reload?: () => void;
};

/** NexNotes screen: editor (M1) with autosave (E02), design system (E03) and organization (M2). */
export default function App({
  api = notesApi,
  organize = defaultOrganizeApi,
  drafts: draftsProp,
  appearanceApi = defaultAppearanceApi,
  prefsApi = defaultPrefsApi,
  dataApi = defaultDataApi,
  updateApi = defaultUpdateApi,
  reload = () => window.location.reload(),
}: Props) {
  const drafts = useMemo(() => draftsProp ?? localDraftStore(), [draftsProp]);
  const look = useAppearance(appearanceApi);
  const prefs = usePrefs(prefsApi);
  const [dialog, setDialog] = useState<Dialogs>(null);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("appearance");
  const [text, setText] = useState("");
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [current, setCurrent] = useState<{ id: string | null; pinned: boolean }>({ id: null, pinned: false });
  const [nav, setNav] = useState<NavState>(emptyNav);
  const [stats, setStats] = useState<EditorStats>({ chars: 0, words: 0 });
  const [ready, setReady] = useState(false);
  const [status, setStatus] = useState<SaveStatus>({ kind: "idle" });
  const [notices, setNotices] = useState<string[]>([]);
  const [hotkey, setHotkey] = useState<HotkeyStatus | null>(null);
  const editorRef = useRef<Editor | null>(null);
  const newSeq = useRef(0);
  const busy = useRef(false);
  /** A note action is running: the editor is read-only so no keystroke falls in between (M2 review H2). */
  const [switching, setSwitching] = useState(false);
  const onEditor = useCallback((e: Editor | null) => {
    editorRef.current = e;
  }, []);
  const notice = useCallback((m: string) => setNotices((n) => (n.includes(m) ? n : [...n, m])), []);

  // Text size by keyboard (Ctrl + = / - / 0) and Ctrl + wheel: saved like the Aparência slider.
  // A short "Texto: 16 px" shows the new size; its timer exists only after a change.
  const [sizeHint, setSizeHint] = useState<number | null>(null);
  const sizeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fontSize = useRef(look.appearance.fontSize);
  useEffect(() => {
    fontSize.current = look.appearance.fontSize;
  }, [look.appearance.fontSize]);
  const lookUpdate = look.update;
  const changeSize = useCallback(
    (step: SizeStep) => {
      const next = nextFontSize(fontSize.current, step);
      fontSize.current = next;
      lookUpdate({ fontSize: next });
      setSizeHint(next);
      if (sizeTimer.current) clearTimeout(sizeTimer.current);
      sizeTimer.current = setTimeout(() => {
        sizeTimer.current = null;
        setSizeHint(null);
      }, 1200);
    },
    [lookUpdate],
  );
  useEffect(() => () => void (sizeTimer.current && clearTimeout(sizeTimer.current)), []);
  useEffect(() => {
    const onWheel = (e: WheelEvent) => {
      const step = sizeStepFromWheel(e);
      if (!step) return;
      e.preventDefault();
      changeSize(step);
    };
    window.addEventListener("wheel", onWheel, { passive: false });
    return () => window.removeEventListener("wheel", onWheel);
  }, [changeSize]);

  const saver = useMemo(
    () =>
      new AutoSaver(api, {
        drafts,
        onStatus: setStatus,
        onNoteCreated: (n) => {
          // A new note got its first save: it is now a real note in the history.
          setCurrent({ id: n.id, pinned: n.pinned });
          setNav((s) => visit(s, n.id));
        },
        onDiverted: () => notice("Esta nota mudou em outro lugar ou foi para a Lixeira. Seu texto foi salvo como uma nota nova."),
      }),
    [api, drafts, notice],
  );

  /** Shows a note (or a new empty one) in the editor. */
  const show = useCallback(
    (note: Note | null, record = true) => {
      saver.load(note);
      setText(note?.body ?? "");
      // A new key on EVERY load, even of the same note: after restoring a version the
      // editor must reload, or the old text would be saved back over the restored one.
      setLoaded({ key: `${note?.id ?? "nova"}#${++newSeq.current}`, markdown: note?.body ?? "", storedBody: note?.body ?? null });
      setCurrent({ id: note?.id ?? null, pinned: note?.pinned ?? false });
      if (note && record) setNav((s) => visit(s, note.id));
    },
    [saver],
  );

  /**
   * Saves the open note and says whether it is REALLY stored. Every action that
   * leaves this note goes through here (M2 criterion 1).
   */
  const settle = useCallback(async (): Promise<boolean> => {
    saver.protect();
    await withTimeout(saver.flush(), SWITCH_WAIT_MS);
    if (!saver.isSettled()) {
      notice(CANT_SWITCH);
      return false;
    }
    return true;
  }, [saver, notice]);

  /**
   * Runs one note action at a time (double Ctrl+N must not race), with the editor
   * read-only meanwhile: text typed between "saved" and "next note shown" would
   * otherwise be thrown away by the switch (M2 review H2).
   */
  const exclusive = useCallback(
    async (fn: () => Promise<void>) => {
      if (busy.current) return;
      busy.current = true;
      setSwitching(true);
      editorRef.current?.setEditable(false, false);
      try {
        await fn();
      } finally {
        busy.current = false;
        setSwitching(false);
        // An action that ends at once (opening the note already open) batches both
        // setSwitching calls: the prop never changes, so give the editor back here.
        const ed = editorRef.current;
        if (ed && !ed.isDestroyed) ed.setEditable(true, false);
      }
    },
    [],
  );

  /** Shows `note` only if the open note is still fully stored right now (no await in between). */
  const showIfSettled = useCallback(
    (note: Note | null, record = true): boolean => {
      if (!saver.isSettled()) {
        notice(CANT_SWITCH);
        return false;
      }
      show(note, record);
      return true;
    },
    [notice, saver, show],
  );

  /** `move`: for back/forward, the history moves only once the switch really happened. */
  const openNote = useCallback(
    (id: string, record = true, move?: (s: NavState) => NavState) =>
      exclusive(async () => {
        setDialog(null);
        if (id === saver.noteId) return;
        if (!(await settle())) return;
        try {
          const note = await api.open(id);
          if (showIfSettled(note, record) && move) setNav(move);
        } catch (e) {
          notice(`Não foi possível abrir a nota: ${errorMessage(e)}`);
          setNav((s) => forget(s, id));
        }
      }),
    [api, exclusive, notice, saver, settle, showIfSettled],
  );

  const newNote = useCallback(
    () =>
      exclusive(async () => {
        setDialog(null);
        if (!(await settle())) return;
        showIfSettled(null);
      }),
    [exclusive, settle, showIfSettled],
  );

  const goBack = useCallback(() => {
    // From a new note not yet in the history, "back" is the note just left (review L2).
    const inHistory = current.id !== null && nav.stack[nav.index] === current.id;
    if (!inHistory && nav.index >= 0) {
      void openNote(nav.stack[nav.index], false);
      return;
    }
    const r = back(nav);
    if (r) void openNote(r.id, false, (s) => back(s)?.state ?? s);
  }, [current.id, nav, openNote]);

  const goForward = useCallback(() => {
    const r = forward(nav);
    if (r) void openNote(r.id, false, (s) => forward(s)?.state ?? s);
  }, [nav, openNote]);

  const duplicate = useCallback(
    () =>
      exclusive(async () => {
        if (!(await settle())) return;
        const id = saver.noteId;
        if (!id) return;
        try {
          showIfSettled(await organize.duplicate(id));
        } catch (e) {
          notice(`Não foi possível duplicar: ${errorMessage(e)}`);
        }
      }),
    [exclusive, notice, organize, saver, settle, showIfSettled],
  );

  const setPinned = useCallback(
    (id: string, pinned: boolean) => {
      if (id === saver.noteId) setCurrent((c) => ({ ...c, pinned }));
    },
    [saver],
  );

  // Pinning does not leave the note: no read-only editor, just one request at a time (review L3).
  const pinBusy = useRef(false);
  const togglePin = useCallback(async () => {
    const id = saver.noteId;
    if (!id || pinBusy.current) return;
    pinBusy.current = true;
    const next = !current.pinned;
    try {
      await organize.pin(id, next);
      setPinned(id, next);
    } catch (e) {
      notice(`Não foi possível fixar: ${errorMessage(e)}`);
    } finally {
      pinBusy.current = false;
    }
  }, [current.pinned, notice, organize, saver, setPinned]);

  /** Sends the OPEN note to the Trash (saved first), then opens the next one. */
  const trashCurrent = useCallback(
    () =>
      exclusive(async () => {
        setDialog(null);
        if (!(await settle())) return;
        // Read after saving: a new note with text was just created by the save (review L1).
        const id = saver.noteId;
        if (!id) {
          showIfSettled(null); // a blank new note: nothing to trash
          return;
        }
        try {
          await organize.trash(id);
          setNav((s) => forget(s, id));
          const next = (await organize.titles()).find((t) => t.id !== id);
          const note = next ? await api.open(next.id) : null;
          // The trashed note's text is stored: load the next one even if it is not "settled".
          show(note);
          notice("Nota enviada para a Lixeira (fica lá por 30 dias).");
        } catch (e) {
          notice(`Não foi possível mandar para a Lixeira: ${errorMessage(e)}`);
        }
      }),
    [api, exclusive, notice, organize, saver, settle, show, showIfSettled],
  );

  const restoreVersion = useCallback(
    async (versionId: number) => {
      let failure: unknown = null;
      await exclusive(async () => {
        const id = saver.noteId;
        if (!id) return;
        if (!(await settle())) {
          failure = new Error(CANT_SWITCH);
          return;
        }
        try {
          await organize.restoreVersion(id, versionId, saver.currentRev);
          show(await api.open(id), false);
          notice("Versão restaurada. O texto que estava antes foi guardado no histórico.");
        } catch (e) {
          failure = e;
        }
      });
      if (failure) throw failure;
    },
    [api, exclusive, notice, organize, saver, settle, show],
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
      setCurrent({ id: s.note?.id ?? null, pinned: s.note?.pinned ?? false });
      if (s.note) setNav((n) => visit(n, s.note!.id));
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

  /**
   * Restore a backup (M4): the open note is saved first and the editor is locked,
   * so no text can land between the save and the swap. The emergency draft is
   * cleared only after the restore worked (it would put old text back on top).
   */
  const restoreBackup = useCallback(
    async (name: string) => {
      // Exclusive like any note switch (review M4-R1): no Ctrl+N, quick capture,
      // duplicate or trash can run until the restore is over. The screen reloads
      // from inside, so the editor is never writable again on the old screen.
      const outcome: { failure: unknown; ran: boolean } = { failure: null, ran: false };
      await exclusive(async () => {
        outcome.ran = true;
        saver.protect();
        await withTimeout(saver.flush(), SWITCH_WAIT_MS);
        if (!saver.isSettled()) {
          outcome.failure = new Error("a nota aberta ainda não foi salva. Restaure depois que ela salvar.");
          return;
        }
        try {
          await dataApi.restore(name);
        } catch (e) {
          // Swapped but not reopened: the screen must reload anyway (review M4-R4).
          if ((e as { code?: string } | null)?.code !== "restored_not_reopened") {
            outcome.failure = e;
            return;
          }
        }
        drafts.clear(); // the old text must not come back on top of the restored notes
        reload();
      });
      if (!outcome.ran) throw new Error("outra ação estava em andamento. Tente de novo.");
      if (outcome.failure) throw outcome.failure;
    },
    [dataApi, drafts, exclusive, reload, saver],
  );

  // Updates (M5): Rust checks at most once a day; the screen only shows what it found.
  const [update, setUpdate] = useState<Available | null>(null);
  const [updating, setUpdating] = useState(false);
  useEffect(() => {
    if (!ready) return;
    let unlisten: (() => void) | undefined;
    let disposed = false;
    updateApi
      .pending()
      .then((u) => u && setUpdate(u))
      .catch(() => {});
    listen<Available>(UPDATE_EVENT, (ev) => setUpdate(ev.payload))
      .then((fn) => (disposed ? fn() : (unlisten = fn)))
      .catch(() => {});
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [ready, updateApi]);

  /** Saves the open note (like "Sair"), then installs; the app restarts by itself. */
  // Exclusive: the editor stays read-only during the download, so no text typed
  // after the save can be lost when the installer closes the app (review M5-S3).
  const installUpdate = useCallback(
    () =>
      exclusive(async () => {
        setUpdating(true);
        saver.protect();
        await withTimeout(saver.flush(), QUIT_FLUSH_WAIT_MS);
        if (!saver.isSettled()) {
          setUpdating(false);
          notice("A nota aberta ainda não foi salva. Atualize depois que ela salvar.");
          return;
        }
        try {
          await updateApi.install();
        } catch (e) {
          setUpdating(false);
          notice(`Não foi possível atualizar: ${errorMessage(e)}`);
        }
      }),
    [exclusive, notice, saver, updateApi],
  );

  // First start (v1.1): the welcome screen opens by itself once (until it is closed).
  const firstRun = !!prefs.native?.firstRun;
  const showWelcome = dialog === "onboarding" || (ready && firstRun && dialog === null);
  const closeOnboarding = useCallback(() => {
    setDialog(null);
    if (firstRun) prefs.finishOnboarding();
  }, [firstRun, prefs]);

  /** After a notice closes, the keyboard goes back to the note (review A4). */
  const backToEditor = useCallback(() => {
    const ed = editorRef.current;
    if (ed && !ed.isDestroyed) setTimeout(() => !overlayIsOpen() && focusEditorNow(ed), 0);
  }, []);

  const openSettings = useCallback((tab: SettingsTab = "appearance") => {
    setSettingsTab(tab);
    setDialog("settings");
  }, []);

  // Keyboard: Esc hides; the internal shortcuts (editable in Settings, M3) act on notes.
  useEffect(() => {
    const run: Record<Action, () => void> = {
      new: () => void newNote(),
      search: () => setDialog((d) => (d === "search" ? null : "search")),
      commands: () => setDialog((d) => (d === "commands" ? null : "commands")),
      pin: () => void togglePin(),
      duplicate: () => void duplicate(),
      back: goBack,
      forward: goForward,
      settings: () => openSettings(),
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      if (shouldHideOnKey(e)) {
        // A dialog/menu takes its own Esc (closes itself); only a bare Esc hides the window.
        if (!overlayIsOpen()) {
          e.preventDefault();
          saveThenHide();
        }
        return;
      }
      // Recording a shortcut in Settings: the key press belongs to the recorder.
      if ((e.target as Element | null)?.closest?.("[data-recording]")) return;
      const step = sizeStepFromKey(e);
      if (step) {
        e.preventDefault();
        e.stopPropagation();
        changeSize(step);
        return;
      }
      const action = (Object.keys(run) as Action[]).find((a) => prefs.keymap[a] && matches(e, prefs.keymap[a]));
      if (!action) return;
      // With a dialog or menu open, only the search/commands toggles are global: the rest
      // (Ctrl+Shift+P on a search row, for example) belongs to the open list (M2 review M1).
      if (overlayIsOpen() && action !== "search" && action !== "commands") return;
      e.preventDefault(); // also stops WebView2 defaults (Ctrl+P prints, Ctrl+N opens a window)
      e.stopPropagation();
      run[action]();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [changeSize, duplicate, goBack, goForward, newNote, openSettings, prefs.keymap, saveThenHide, togglePin]);

  // Tray ("Nova nota", "Configurações") and quick capture: the action waits in Rust
  // until the screen takes it, so it also works right after economy mode rebuilt the window.
  const actions = useRef<(a: string | null) => void>(() => {});
  useEffect(() => {
    actions.current = (a) => {
      if (a === "capture") void newNote();
      else if (a === "settings") openSettings();
    };
  }, [newNote, openSettings]);
  useEffect(() => {
    if (!ready) return;
    const take = () =>
      void takePendingAction()
        .then((a) => actions.current(a))
        .catch(() => {});
    take();
    let unlisten: (() => void) | undefined;
    let disposed = false;
    listen(ACTION_EVENT, take)
      .then((fn) => (disposed ? fn() : (unlisten = fn)))
      .catch(() => {});
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [ready]);

  // Economy mode (D-011): Rust asks before closing the hidden window. Answer
  // "saved" only when everything is on disk; otherwise the window stays.
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let disposed = false;
    listen<number>(UNLOAD_EVENT, (ev) => {
      saver.protect();
      void withTimeout(saver.flush(), QUIT_FLUSH_WAIT_MS).then(() => unloadReady(ev.payload, saver.isSettled()).catch(() => {}));
    })
      .then((fn) => (disposed ? fn() : (unlisten = fn)))
      .catch(() => {});
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [saver]);

  // Focus in: cursor ready. Focus out (Alt + /, clicking elsewhere, X): save now.
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let disposed = false;
    getCurrentWindow()
      .onFocusChanged(({ payload: focused }) => {
        if (focused) {
          showSeq.current++;
          const ed = editorRef.current;
          if (ed && !ed.view.hasFocus() && !overlayIsOpen()) focusEditorNow(ed);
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

  // Back in the editor after a dialog closes.
  useEffect(() => {
    if (dialog === null && ready) {
      const ed = editorRef.current;
      if (ed && !ed.isDestroyed) setTimeout(() => !overlayIsOpen() && focusEditorNow(ed), 0);
    }
  }, [dialog, ready]);

  const onChange = (value: string) => {
    setText(value);
    saver.change(value);
  };

  // Settings has the latest status (a shortcut fixed there clears the warning, review M3-2).
  const hotkeyError = prefs.native ? (prefs.native.global?.error ?? null) : (hotkey?.error ?? null);
  const title = isBlank(text) ? "Nova nota" : deriveTitle(text);
  const label = statusLabel(status);
  const open = (d: Exclude<Dialogs, null>) => () => setDialog(d);
  const close = (o: boolean) => !o && setDialog(null);

  // Memoized so the palette does not re-render on every keystroke (review L5).
  const keymap = prefs.keymap;
  const commands: Command[] = useMemo(() => [
    { id: "new", label: "Nova nota", icon: "plus", shortcut: keymap.new || undefined, run: () => void newNote() },
    { id: "search", label: "Buscar notas", icon: "search", shortcut: keymap.search || undefined, run: () => setDialog("search") },
    { id: "pin", label: current.pinned ? "Desafixar nota" : "Fixar nota", icon: "pin", shortcut: keymap.pin || undefined, run: () => void togglePin(), disabled: !current.id },
    { id: "dup", label: "Duplicar nota", icon: "duplicate", shortcut: keymap.duplicate || undefined, run: () => void duplicate(), disabled: !current.id },
    { id: "back", label: "Voltar para a nota anterior", icon: "back", shortcut: keymap.back || undefined, run: goBack, disabled: !back(nav) },
    { id: "fwd", label: "Avançar", icon: "forward", shortcut: keymap.forward || undefined, run: goForward, disabled: !forward(nav) },
    { id: "history", label: "Histórico da nota", icon: "history", run: () => setDialog("history"), disabled: !current.id },
    { id: "trash-note", label: "Mandar nota para a Lixeira", icon: "trash", run: () => void trashCurrent() },
    { id: "trash", label: "Abrir a Lixeira", icon: "trash", run: () => setDialog("trash") },
    { id: "settings", label: "Configurações", icon: "settings", shortcut: keymap.settings, run: () => openSettings() },
    { id: "look", label: "Aparência", icon: "palette", run: () => openSettings("appearance") },
    { id: "welcome", label: "Boas-vindas e dicas", icon: "grid", run: () => setDialog("onboarding") },
    { id: "keys", label: "Atalhos", icon: "keyboard", run: () => openSettings("shortcuts") },
    { id: "showcase", label: "Componentes (vitrine)", icon: "grid", run: () => setDialog("showcase") },
  ], [current.id, current.pinned, duplicate, goBack, goForward, keymap, nav, newNote, openSettings, togglePin, trashCurrent]);

  return (
    <div className="shell">
      <header className="bar" data-tauri-drag-region>
        <Menu
          label="Mais ações"
          items={[
            { label: "Nova nota", icon: "plus", shortcut: keymap.new || undefined, onSelect: () => void newNote() },
            { label: "Buscar notas", icon: "search", shortcut: keymap.search || undefined, onSelect: open("search") },
            { label: "Comandos", icon: "grid", shortcut: keymap.commands || undefined, onSelect: open("commands") },
            ...(current.id
              ? [
                  { label: current.pinned ? "Desafixar" : "Fixar", icon: "pin" as const, shortcut: keymap.pin || undefined, onSelect: () => void togglePin() },
                  { label: "Histórico", icon: "history" as const, onSelect: open("history") },
                ]
              : []),
            { label: "Lixeira", icon: "trash", onSelect: open("trash") },
            { label: "Configurações", icon: "settings", shortcut: keymap.settings, onSelect: () => openSettings() },
            { label: "Boas-vindas e dicas", icon: "grid", onSelect: open("onboarding") },
          ]}
        />
        {/* All notes / search, next to the menu (v1.1.1). */}
        <IconButton icon="notes" label={keymap.search ? `Minhas notas (${keymap.search})` : "Minhas notas"} onClick={open("search")} />
        <span className="bar-title" data-tauri-drag-region>
          {current.pinned && <span className="nn-sr-only">Fixada: </span>}
          {title}
        </span>
        <IconButton icon="close" label="Esconder (Esc)" onClick={saveThenHide} />
      </header>
      <Suspense fallback={null}>
        {showWelcome && <Onboarding open onClose={closeOnboarding} prefs={prefs} />}
        {dialog === "settings" && (
          <SettingsDialog
            open
            onOpenChange={close}
            look={look}
            prefs={prefs}
            tab={settingsTab}
            onShowcase={open("showcase")}
            data={dataApi}
            onRestore={restoreBackup}
            updateApi={updateApi}
            onUpdateFound={setUpdate}
            onImported={(n) => notice(`${n} ${n === 1 ? "nota importada" : "notas importadas"}. Elas estão na busca (Ctrl+P).`)}
          />
        )}
        {dialog === "showcase" && <Showcase open onOpenChange={close} look={look} />}
        {dialog === "search" && (
          <SearchDialog
            open
            onOpenChange={close}
            api={organize}
            currentId={current.id}
            onOpen={(id) => void openNote(id)}
            onTrashed={() => void trashCurrent()}
            onPinned={setPinned}
          />
        )}
        {dialog === "commands" && <CommandPalette open onOpenChange={close} commands={commands} />}
        {dialog === "trash" && <TrashDialog open onOpenChange={close} api={organize} onRestored={() => notice("Nota restaurada. Ela está na busca (Ctrl+P).")} />}
        {dialog === "history" && <HistoryDialog open onOpenChange={close} api={organize} noteId={current.id} onRestore={restoreVersion} />}
      </Suspense>
      {sizeHint !== null && (
        <div className="size-hint" role="status">
          Texto: {sizeHint} px
        </div>
      )}
      <div className="notices" aria-live="polite">
      {hotkeyError && (
        <div className="notice" role="alert">
          {hotkeyError}
        </div>
      )}
      {update && (
        <div className="notice notice-update">
          <span>
            Versão {update.version} disponível (você usa a {update.current}).
          </span>
          <span className="nn-row">
            <button type="button" className="nn-btn nn-btn-primary" disabled={updating} onClick={() => void installUpdate()}>
              {updating ? "Atualizando…" : "Atualizar agora"}
            </button>
            <button
              type="button"
              className="nn-btn nn-btn-ghost"
              disabled={updating}
              onClick={() => {
                setUpdate(null);
                backToEditor();
              }}
            >
              Depois
            </button>
          </span>
        </div>
      )}
      {notices.map((n, i) => (
        <div key={n} className="notice">
          {n}
          <button
            type="button"
            className="notice-close"
            aria-label="Fechar aviso"
            onClick={() => {
              setNotices((all) => all.filter((_, j) => j !== i));
              backToEditor();
            }}
          >
            ✕
          </button>
        </div>
      ))}
      </div>
      {loaded ? (
        <NoteEditor
          noteKey={loaded.key}
          markdown={loaded.markdown}
          editable={ready && !switching}
          spellcheck={prefs.editor.spellcheck}
          onChange={onChange}
          onLoaded={(identical, raw) => {
            if (identical || loaded.storedBody === null) return;
            // M1 safety net: the editor would rewrite this stored text: keep it first, and say so.
            saver.preserveOriginal(loaded.storedBody);
            notice(
              raw
                ? "Esta nota tem uma formatação que o editor não conseguiu montar: ela foi aberta como texto puro, sem perder nada."
                : "Esta nota tem partes que o editor mostra de outro jeito (por exemplo tabelas, imagens ou HTML). O texto original fica guardado antes da primeira alteração.",
            );
          }}
          onSerializeError={(message) => notice(`Não foi possível converter a nota para salvar (${message}). O último texto salvo continua guardado.`)}
          onStats={setStats}
          onOpenLink={(href) => void openUrl(href).catch(() => notice(`Não foi possível abrir ${href}.`))}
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
          <span className={`save save-${status.kind}`} aria-hidden={status.kind !== "error"}>
            {" · "}
            {label}
          </span>
        )}
        {/* Always mounted; "Salvando…/Salvo" every pause would interrupt a screen reader user typing. */}
        <span className="nn-sr-only" role="status">
          {status.kind === "error" ? "Atenção: a nota ainda não foi salva. Veja o rodapé." : ""}
        </span>
      </footer>
    </div>
  );
}
