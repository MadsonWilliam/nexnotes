import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const invoke = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...a: unknown[]) => invoke(...a) }));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({ onFocusChanged: () => Promise.resolve(() => {}) }),
}));
const listeners = new Map<string, (ev: { payload: unknown }) => void>();
vi.mock("@tauri-apps/api/event", () => ({
  listen: (name: string, h: (ev: { payload: unknown }) => void) => {
    listeners.set(name, h);
    return Promise.resolve(() => {});
  },
}));
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: vi.fn() }));

import App from "./App";
import type { Editor as TiptapEditor } from "@tiptap/core";
import { getMarkdown } from "./editor/markdown";
import { DEFAULT_APPEARANCE } from "./theme/theme";
import type { Draft, DraftStore } from "./lib/draft";
import type { NotesApi, OrganizeApi } from "./lib/notes";
import { DEFAULT_KEYMAP, type Keymap } from "./lib/keymap";
import { DEFAULT_EDITOR, type NativePrefs, type PrefsApi } from "./lib/prefs";
import { applyEditorPrefs } from "./lib/usePrefs";

const look = { load: vi.fn(async () => DEFAULT_APPEARANCE), save: vi.fn(async () => {}), setEffect: vi.fn(async () => {}) };

function memDrafts(): DraftStore {
  let v: Draft | null = null;
  return {
    read: () => v,
    write: (d) => {
      v = d;
      return true;
    },
    clear: () => {
      v = null;
    },
  };
}

function backend(opts: { failSaves?: boolean } = {}) {
  const rows = new Map<string, { body: string; rev: number }>([["a", { body: "Nota A", rev: 1 }]]);
  const log: string[] = [];
  let seq = 0;
  const toNote = (id: string) => ({ id, title: rows.get(id)!.body, body: rows.get(id)!.body, pinned: false, rev: rows.get(id)!.rev, createdAt: 0, updatedAt: 0 });
  const api: NotesApi = {
    bootstrap: vi.fn(async () => ({ note: toNote("a"), quarantined: null, preMigrationBackup: null, dataFile: "x" })),
    open: vi.fn(async (id: string) => toNote(id)),
    create: vi.fn(async (body: string) => {
      const id = `n${++seq}`;
      rows.set(id, { body, rev: 1 });
      log.push(`create:${body}`);
      return toNote(id);
    }),
    save: vi.fn(async (id: string, body: string, rev: number) => {
      if (opts.failSaves) throw { code: "io", message: "disco cheio" };
      const r = rows.get(id)!;
      if (r.rev !== rev) throw { code: "conflict", message: "conflito" };
      r.body = body;
      r.rev++;
      log.push(`save:${id}:${body}`);
      return { rev: r.rev, title: body, updatedAt: 0 };
    }),
    snapshot: vi.fn(async () => true),
  };
  const organize = { titles: vi.fn(async () => []), search: vi.fn(async () => []) } as unknown as OrganizeApi;
  return { api, organize, rows, log };
}

const NATIVE: NativePrefs = {
  firstRun: false,
  hotkeys: { global: "Alt+/", capture: null },
  window: { alwaysOnTop: true, hideOnBlur: false },
  system: { autostart: true, economy: false, economyMinutes: 15, updateCheck: true },
  global: { shortcut: "Alt+/", error: null },
  capture: null,
  overrideGlobal: null,
  autostartError: null,
};

function fakePrefs(keymap: Keymap = DEFAULT_KEYMAP) {
  const api = {
    native: vi.fn(async () => NATIVE),
    setHotkeys: vi.fn(async (h) => ({ ...NATIVE, hotkeys: h })),
    setWindow: vi.fn(async (w) => ({ ...NATIVE, window: w })),
    setSystem: vi.fn(async (s) => ({ ...NATIVE, system: s })),
    loadEditor: vi.fn(async () => DEFAULT_EDITOR),
    saveEditor: vi.fn(async () => {}),
    loadKeymap: vi.fn(async () => keymap),
    saveKeymap: vi.fn(async () => {}),
    openDataDir: vi.fn(async () => {}),
    finishOnboarding: vi.fn(async () => NATIVE),
  } satisfies PrefsApi;
  return api;
}

type EditorEl = HTMLElement & { editor: TiptapEditor };
const editorEl = () => screen.getByLabelText("Texto da nota") as EditorEl;
const md = () => getMarkdown(editorEl().editor, null);
const waitMd = (t: string) => waitFor(() => expect(md()).toBe(t));
const typeNote = (t: string) =>
  act(() => {
    editorEl().editor.commands.setContent(t, { contentType: "markdown", emitUpdate: true });
  });
const ctrl = (key: string, shift = false) =>
  act(() => {
    fireEvent.keyDown(window, { key, ctrlKey: true, shiftKey: shift });
  });

function setup(
  opts: { keymap?: Keymap; failSaves?: boolean; pending?: string | null; before?: (p: ReturnType<typeof fakePrefs>) => void } = {},
) {
  const b = backend({ failSaves: opts.failSaves });
  const prefs = fakePrefs(opts.keymap);
  opts.before?.(prefs);
  let pending = opts.pending ?? null;
  invoke.mockImplementation(async (cmd: string) => {
    if (cmd === "pending_action_take") {
      const p = pending;
      pending = null;
      return p;
    }
    return undefined;
  });
  render(<App api={b.api} organize={b.organize} drafts={memDrafts()} appearanceApi={look} prefsApi={prefs} />);
  return { b, prefs, setPending: (p: string) => (pending = p) };
}

afterEach(() => {
  cleanup();
  invoke.mockReset();
  listeners.clear();
});

describe("M3: shortcuts follow the keymap", () => {
  it("a custom shortcut works and the old one stops", async () => {
    const { b } = setup({ keymap: { ...DEFAULT_KEYMAP, new: "Ctrl+J" } });
    await waitMd("Nota A");
    await waitFor(() => expect(screen.getByLabelText("Texto da nota")).toBeTruthy());
    await act(async () => new Promise((r) => setTimeout(r, 0))); // keymap loaded
    ctrl("n");
    await new Promise((r) => setTimeout(r, 50));
    expect(md()).toBe("Nota A");
    ctrl("j");
    await waitMd("");
    typeNote("Pelo Ctrl+J");
    await waitFor(() => expect(b.log).toContain("create:Pelo Ctrl+J"));
  });

  it("Ctrl+, opens Settings; a switch saves at once", async () => {
    const { prefs } = setup();
    await waitMd("Nota A");
    ctrl(",");
    expect(await screen.findByRole("tab", { name: "Aparência", selected: true })).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: "Janela" }));
    fireEvent.click(await screen.findByRole("switch", { name: "Esconder ao perder o foco" }));
    await waitFor(() => expect(prefs.setWindow).toHaveBeenCalledWith({ alwaysOnTop: true, hideOnBlur: true }));
    expect(screen.queryByRole("button", { name: /salvar/i })).toBeNull();
  });

  it("recording a shortcut: conflicts are refused, a free one is saved", async () => {
    const { prefs } = setup();
    await waitMd("Nota A");
    ctrl(",");
    fireEvent.click(await screen.findByRole("tab", { name: "Atalhos" }));
    fireEvent.click(screen.getByRole("button", { name: /^Nova nota: Ctrl\+N/ }));
    const rec = screen.getByRole("button", { name: "Pressione o atalho…" });
    // Ctrl+P is "Buscar notas": refused, and the search does NOT open while recording.
    fireEvent.keyDown(rec, { key: "p", ctrlKey: true });
    expect(screen.getByRole("alert").textContent).toMatch(/Buscar notas/);
    expect(screen.queryByRole("combobox", { name: "Buscar notas" })).toBeNull();
    fireEvent.keyDown(rec, { key: "b", ctrlKey: true });
    expect(screen.getByRole("alert").textContent).toMatch(/editor/);
    fireEvent.keyDown(rec, { key: "j", ctrlKey: true });
    await waitFor(() => expect(prefs.saveKeymap).toHaveBeenCalledWith({ ...DEFAULT_KEYMAP, new: "Ctrl+J" }));
    expect(screen.getByRole("button", { name: /^Nova nota: Ctrl\+J/ })).toBeTruthy();
  });

  it("a global shortcut Windows refuses shows why and keeps the old one", async () => {
    const { prefs } = setup();
    prefs.setHotkeys.mockRejectedValueOnce({ code: "hotkey", message: "O atalho Alt+Q já está sendo usado por outro programa" });
    await waitMd("Nota A");
    ctrl(",");
    fireEvent.click(await screen.findByRole("tab", { name: "Atalhos" }));
    const field = await screen.findByLabelText("Abrir e esconder (de qualquer programa)");
    fireEvent.change(field, { target: { value: "Alt+Q" } });
    fireEvent.click(screen.getAllByRole("button", { name: "Usar" })[0]);
    expect((await screen.findByRole("alert")).textContent).toMatch(/outro programa/);
    expect(prefs.setHotkeys).toHaveBeenCalledWith({ global: "Alt+Q", capture: null });
  });
});

describe("M3 review fixes", () => {
  it("Esc while recording cancels the recording only; a lone Ctrl gives no warning", async () => {
    setup();
    await waitMd("Nota A");
    ctrl(",");
    fireEvent.click(await screen.findByRole("tab", { name: "Atalhos" }));
    fireEvent.click(screen.getByRole("button", { name: /^Nova nota: Ctrl\+N/ }));
    const rec = screen.getByRole("button", { name: "Pressione o atalho…" });
    fireEvent.keyDown(rec, { key: "Control", ctrlKey: true });
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.keyDown(rec, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("button", { name: "Pressione o atalho…" })).toBeNull());
    expect(screen.getByRole("tab", { name: "Atalhos" })).toBeTruthy(); // Settings still open
  });

  it("a saved shortcut that failed can be tried again; the warning follows Settings", async () => {
    const failing = { ...NATIVE, global: { shortcut: "Alt+/", error: "O atalho Alt+/ já está sendo usado por outro programa" } };
    const { prefs } = setup({
      before: (p) => {
        p.native.mockResolvedValue(failing);
        p.setHotkeys.mockResolvedValue(NATIVE);
      },
    });
    await waitMd("Nota A");
    expect(await screen.findByText(/já está sendo usado/, { selector: ".notice" })).toBeTruthy();
    ctrl(",");
    fireEvent.click(await screen.findByRole("tab", { name: "Atalhos" }));
    const use = (await screen.findAllByRole("button", { name: "Usar" }))[0];
    expect((use as HTMLButtonElement).disabled).toBe(false); // same text, but it failed: retry allowed
    fireEvent.click(use);
    await waitFor(() => expect(prefs.setHotkeys).toHaveBeenCalledWith({ global: "Alt+/", capture: null }));
    await waitFor(() => expect(screen.queryByText(/já está sendo usado/, { selector: ".notice" })).toBeNull());
  });

  it("a choice that could not be saved does not stay on screen", async () => {
    const { prefs } = setup();
    prefs.setSystem.mockRejectedValueOnce({ code: "unavailable", message: "banco indisponível" });
    await waitMd("Nota A");
    ctrl(",");
    fireEvent.click(await screen.findByRole("tab", { name: "Sistema" }));
    const sw = await screen.findByRole("switch", { name: "Modo econômico" });
    fireEvent.click(sw);
    expect((await screen.findByRole("alert")).textContent).toMatch(/banco indisponível/);
    await waitFor(() => expect((screen.getByRole("switch", { name: "Modo econômico" }) as HTMLInputElement).checked).toBe(false));
  });
});

describe("M3: tray actions and economy mode", () => {
  it("a quick capture waiting at startup opens a new note", async () => {
    setup({ pending: "capture" });
    await waitMd("");
  });

  it("the tray asks for Settings while the app is open", async () => {
    const { setPending } = setup();
    await waitMd("Nota A");
    await waitFor(() => expect(listeners.has("nexnotes://action")).toBe(true));
    setPending("settings");
    await act(async () => listeners.get("nexnotes://action")!({ payload: "settings" }));
    expect(await screen.findByRole("tab", { name: "Aparência" })).toBeTruthy();
  });

  it("economy mode: the screen answers 'saved' only after the text is on disk", async () => {
    const { b } = setup();
    await waitMd("Nota A");
    typeNote("Nota A antes de liberar");
    await act(async () => listeners.get("nexnotes://unload")!({ payload: 7 }));
    await waitFor(() => expect(invoke).toHaveBeenCalledWith("unload_ready", { generation: 7, saved: true }));
    expect(b.rows.get("a")!.body).toBe("Nota A antes de liberar");
  });

  it("economy mode: a failing save keeps the window (answers 'not saved')", async () => {
    setup({ failSaves: true });
    await waitMd("Nota A");
    typeNote("não salva");
    await act(async () => listeners.get("nexnotes://unload")!({ payload: 3 }));
    await waitFor(() => expect(invoke).toHaveBeenCalledWith("unload_ready", { generation: 3, saved: false }), { timeout: 6000 });
  }, 10_000);
});

describe("M3: editor options", () => {
  it("code line numbers and wrap become attributes CSS reads", () => {
    const root = document.createElement("html");
    applyEditorPrefs({ spellcheck: true, codeLineNumbers: true, codeWrap: false }, root);
    expect(root.dataset.codeLines).toBe("on");
    expect(root.dataset.codeWrap).toBe("off");
  });

  it("spell checking can be turned off", async () => {
    const b = backend();
    const prefs = fakePrefs();
    prefs.loadEditor.mockResolvedValue({ ...DEFAULT_EDITOR, spellcheck: false });
    invoke.mockResolvedValue(undefined);
    render(<App api={b.api} organize={b.organize} drafts={memDrafts()} appearanceApi={look} prefsApi={prefs} />);
    await waitMd("Nota A");
    await waitFor(() => expect(editorEl().getAttribute("spellcheck")).toBe("false"));
  });
});
