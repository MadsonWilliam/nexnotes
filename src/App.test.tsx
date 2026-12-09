import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const invoke = vi.fn().mockResolvedValue(undefined);
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...a: unknown[]) => invoke(...a) }));

let focusHandler: ((e: { payload: boolean }) => void) | undefined;
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({
    onFocusChanged: (h: (e: { payload: boolean }) => void) => {
      focusHandler = h;
      return Promise.resolve(() => {});
    },
  }),
}));

let flushHandler: (() => void) | undefined;
vi.mock("@tauri-apps/api/event", () => ({
  listen: (name: string, h: () => void) => {
    if (name === "nexnotes://flush") flushHandler = h;
    return Promise.resolve(() => {});
  },
}));

import App, { countChars, overlayIsOpen } from "./App";
import type { Editor as TiptapEditor } from "@tiptap/core";
import { getMarkdown } from "./editor/markdown";
import { DEFAULT_APPEARANCE } from "./theme/theme";
import type { AppearanceApi } from "./theme/appearance";

/** Appearance never touches Rust in these tests. */
const fakeLook: AppearanceApi = {
  load: vi.fn(async () => DEFAULT_APPEARANCE),
  save: vi.fn(async () => {}),
  setEffect: vi.fn(async () => {}),
};
import { shouldHideOnKey } from "./lib/window";
import type { Draft, DraftStore } from "./lib/draft";
import type { Bootstrap, Note, NotesApi } from "./lib/notes";

function memDrafts(initial: Draft | null = null): DraftStore & { value: Draft | null } {
  const s = {
    value: initial,
    read: () => s.value,
    write: (d: Draft) => {
      s.value = d;
      return true;
    },
    clear: () => {
      s.value = null;
    },
  };
  return s;
}

type EditorEl = HTMLElement & { editor: TiptapEditor };
const editorEl = () => screen.getByLabelText("Texto da nota") as EditorEl;
/** What the note holds now, as Markdown (what would be saved). */
const md = () => getMarkdown(editorEl().editor, null);
/** Waits until the editor shows the note. */
const waitMd = (text: string) => waitFor(() => expect(md()).toBe(text));
/** Types by replacing the content through the real editor (fires onUpdate like typing). */
const typeNote = (text: string) =>
  act(() => {
    editorEl().editor.commands.setContent(text, { contentType: "markdown", emitUpdate: true });
  });

const note = (id: string, body: string, rev = 1): Note => ({ id, title: body, body, pinned: false, rev, createdAt: 0, updatedAt: 0 });

/** One timeline for saves and Rust commands, to prove ORDER (save before hide/quit). */
let timeline: string[] = [];

/** `saveDelayMs`: saves resolve on a real timer, so a wrong order would show. */
function fakeApi(last: Note | null = null, saveDelayMs = 0): NotesApi & { saved: string[] } {
  const saved: string[] = [];
  const done = async (body: string) => {
    if (saveDelayMs) await new Promise((r) => setTimeout(r, saveDelayMs));
    saved.push(body);
    timeline.push(`saved:${body}`);
  };
  return {
    saved,
    bootstrap: vi.fn(async (): Promise<Bootstrap> => ({ note: last, quarantined: null, preMigrationBackup: null, dataFile: "x" })),
    open: vi.fn(),
    create: vi.fn(async (body: string) => {
      await done(body);
      return note("novo", body);
    }),
    save: vi.fn(async (_id: string, body: string, rev: number) => {
      await done(body);
      return { rev: rev + 1, title: body, updatedAt: 0 };
    }),
    snapshot: vi.fn(async (_id: string, body: string) => {
      timeline.push(`snapshot:${body}`);
      return true;
    }),
  };
}

function recordInvoke(extra?: (cmd: string) => unknown) {
  invoke.mockImplementation((cmd: string) => {
    timeline.push(`invoke:${cmd}`);
    return Promise.resolve(extra?.(cmd));
  });
}

afterEach(() => {
  cleanup();
  invoke.mockReset();
  invoke.mockResolvedValue(undefined);
  timeline = [];
  vi.useRealTimers();
});

/** Reads the screen does on its own at startup (shortcut status, settings, waiting actions). */
const STARTUP_READS = new Set(["invoke:hotkey_status", "invoke:setting_get", "invoke:prefs_get", "invoke:pending_action_take", "invoke:update_pending"]);

describe("shouldHideOnKey", () => {
  it("hides on a plain Escape", () => {
    expect(shouldHideOnKey({ key: "Escape", defaultPrevented: false, isComposing: false })).toBe(true);
  });
  it("ignores Escape already handled by a popup or during IME composition", () => {
    expect(shouldHideOnKey({ key: "Escape", defaultPrevented: true, isComposing: false })).toBe(false);
    expect(shouldHideOnKey({ key: "Escape", defaultPrevented: false, isComposing: true })).toBe(false);
  });
  it("ignores other keys", () => {
    expect(shouldHideOnKey({ key: "a", defaultPrevented: false, isComposing: false })).toBe(false);
  });
});

describe("countChars", () => {
  it("counts like Rust (an emoji is one character)", () => {
    expect(countChars("ação")).toBe(4);
    expect(countChars("🚀a")).toBe(2);
  });
});

describe("App", () => {
  it("starts empty with a placeholder title when there are no notes", async () => {
    render(<App appearanceApi={fakeLook} api={fakeApi()} drafts={memDrafts()} />);
    expect(screen.getByText("Nova nota")).toBeTruthy();
    await waitFor(() => expect(editorEl().editor.isEditable).toBe(true));
    expect(screen.getByText(/0 caracteres/)).toBeTruthy();
  });

  it("opens on the last note", async () => {
    render(<App appearanceApi={fakeLook} api={fakeApi(note("a", "Última nota\ncorpo"))} drafts={memDrafts()} />);
    expect(await screen.findByText("Última nota")).toBeTruthy();
    await waitMd("Última nota\ncorpo");
  });

  it("uses the first line as the title and saves after typing", async () => {
    const api = fakeApi();
    render(<App appearanceApi={fakeLook} api={api} drafts={memDrafts()} />);
    await waitFor(() => expect(editorEl().editor.isEditable).toBe(true));
    typeNote("Primeira linha é título\nola tudo bem ?");
    expect(screen.getByText("Primeira linha é título")).toBeTruthy();
    await waitFor(() => expect(api.saved).toEqual(["Primeira linha é título\nola tudo bem ?"]));
    expect(await screen.findByText(/Salvo/)).toBeTruthy();
  });

  it("losing focus saves at once (no 300 ms wait)", async () => {
    const api = fakeApi(note("a", "x"));
    render(<App appearanceApi={fakeLook} api={api} drafts={memDrafts()} />);
    await waitMd("x");
    vi.useFakeTimers();
    typeNote("x editado");
    await act(async () => {
      focusHandler?.({ payload: false });
      await Promise.resolve();
    });
    vi.useRealTimers();
    await waitFor(() => expect(api.saved).toEqual(["x editado"]));
  });

  it("Esc: the save finishes BEFORE the window is hidden", async () => {
    recordInvoke();
    const api = fakeApi(note("a", "x"), 50);
    render(<App appearanceApi={fakeLook} api={api} drafts={memDrafts()} />);
    await waitMd("x");
    typeNote("antes de esconder");
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(timeline).toContain("invoke:hide_window"));
    const tl = timeline.filter((t) => !STARTUP_READS.has(t));
    expect(tl).toEqual(["saved:antes de esconder", "invoke:hide_window"]);
  });

  it("quit from the tray: draft first, save, THEN flush_done", async () => {
    recordInvoke();
    const api = fakeApi(note("a", "x"), 50);
    const drafts = memDrafts();
    render(<App appearanceApi={fakeLook} api={api} drafts={drafts} />);
    await waitMd("x");
    typeNote("antes de sair");
    await act(async () => flushHandler?.());
    // Synchronously protected, before the slow save even started.
    expect(drafts.value?.body).toBe("antes de sair");
    await waitFor(() => expect(timeline).toContain("invoke:flush_done"));
    const tl = timeline.filter((t) => !STARTUP_READS.has(t));
    expect(tl).toEqual(["saved:antes de sair", "invoke:flush_done"]);
    expect(drafts.value).toBeNull();
  });

  // Review E02: a late hide (after a slow save) must not hide a window the user reopened.
  it("a hide still waiting for a save is cancelled if the window is shown again", async () => {
    recordInvoke();
    const api = fakeApi(note("a", "x"), 80);
    render(<App appearanceApi={fakeLook} api={api} drafts={memDrafts()} />);
    await waitMd("x");
    typeNote("lento");
    fireEvent.keyDown(window, { key: "Escape" });
    // User hits Alt+/ twice meanwhile: window hidden by Rust, then shown and focused again.
    await act(async () => focusHandler?.({ payload: true }));
    await waitFor(() => expect(api.saved).toEqual(["lento"]));
    await new Promise((r) => setTimeout(r, 30));
    expect(timeline).not.toContain("invoke:hide_window");
  });

  it("re-applies an emergency draft on open and saves it", async () => {
    const api = fakeApi(note("a", "velho"));
    const drafts = memDrafts({ noteId: "a", body: "texto que não salvou", at: 1 });
    render(<App appearanceApi={fakeLook} api={api} drafts={drafts} />);
    await waitMd("texto que não salvou");
    expect(screen.getByText(/Recuperamos/)).toBeTruthy();
    await waitFor(() => expect(api.saved).toEqual(["texto que não salvou"]));
    expect(drafts.value).toBeNull();
  });

  it("a failed save is shown and the text goes to the emergency draft", async () => {
    const api = fakeApi(note("a", "x"));
    api.save = vi.fn(async () => {
      throw { code: "io", message: "disco cheio" };
    });
    const drafts = memDrafts();
    render(<App appearanceApi={fakeLook} api={api} drafts={drafts} />);
    await waitMd("x");
    typeNote("não perder");
    expect(await screen.findByText(/Não salvo/)).toBeTruthy();
    expect(drafts.value).toMatchObject({ noteId: "a", body: "não perder" });
  });

  it("shows why the shortcut is not working", async () => {
    invoke.mockImplementation((cmd: string) =>
      Promise.resolve(cmd === "hotkey_status" ? { shortcut: "Alt+/", error: "O atalho Alt+/ já está sendo usado" } : undefined),
    );
    render(<App appearanceApi={fakeLook} api={fakeApi()} drafts={memDrafts()} />);
    expect((await screen.findByRole("alert")).textContent).toContain("já está sendo usado");
  });

  it("shows no warning when the shortcut is registered", async () => {
    invoke.mockImplementation((cmd: string) =>
      Promise.resolve(cmd === "hotkey_status" ? { shortcut: "Alt+/", error: null } : undefined),
    );
    render(<App appearanceApi={fakeLook} api={fakeApi()} drafts={memDrafts()} />);
    await screen.findByText("Nova nota");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  // E03: Esc inside a dialog/menu closes that, never the whole window.
  it("Esc does not hide the window while a dialog or menu is open", async () => {
    recordInvoke();
    render(<App appearanceApi={fakeLook} api={fakeApi(note("a", "x"))} drafts={memDrafts()} />);
    await waitMd("x");
    const dlg = document.createElement("div");
    dlg.setAttribute("role", "dialog");
    document.body.appendChild(dlg);
    expect(overlayIsOpen()).toBe(true);
    fireEvent.keyDown(window, { key: "Escape" });
    await new Promise((r) => setTimeout(r, 30));
    expect(timeline).not.toContain("invoke:hide_window");
    dlg.remove();
    expect(overlayIsOpen()).toBe(false);
  });

  // M1 bug (found by the e2e): after Alt + /, typing went nowhere.
  it("the keyboard is in the editor when the app opens and when the window comes back", async () => {
    render(<App appearanceApi={fakeLook} api={fakeApi(note("a", "x"))} drafts={memDrafts()} />);
    await waitMd("x");
    await waitFor(() => expect(document.activeElement).toBe(editorEl()));
    (document.activeElement as HTMLElement).blur();
    expect(document.activeElement).not.toBe(editorEl());
    await act(async () => focusHandler?.({ payload: true }));
    expect(document.activeElement).toBe(editorEl()); // at once, no animation frame
  });

  // M1: opening a note in the editor must never write anything.
  it("only opening a note writes nothing, even one the editor would rewrite", async () => {
    recordInvoke();
    const api = fakeApi(note("a", "preço 5*3 e a_b"));
    render(<App appearanceApi={fakeLook} api={api} drafts={memDrafts()} />);
    await waitFor(() => expect(editorEl().editor.getText()).toContain("5*3"));
    await new Promise((r) => setTimeout(r, 400));
    expect(api.saved).toEqual([]);
    expect(timeline.filter((t) => t.startsWith("snapshot"))).toEqual([]);
  });

  // M1 safety net, end to end in the screen.
  it("editing a note the editor rewrites keeps the stored original first", async () => {
    recordInvoke();
    const api = fakeApi(note("a", "preço 5*3"));
    render(<App appearanceApi={fakeLook} api={api} drafts={memDrafts()} />);
    await waitFor(() => expect(editorEl().editor.getText()).toContain("5*3"));
    typeNote("preço 5*3 editado");
    await waitFor(() => expect(api.saved).toHaveLength(1));
    expect(timeline.filter((t) => !t.startsWith("invoke:"))).toEqual(["snapshot:preço 5*3", "saved:preço 5\\*3 editado"]);
  });

  it("a note the editor keeps identical takes no safety copy", async () => {
    recordInvoke();
    const api = fakeApi(note("a", "Simples\n\n- [ ] tarefa"));
    render(<App appearanceApi={fakeLook} api={api} drafts={memDrafts()} />);
    await waitMd("Simples\n\n- [ ] tarefa");
    typeNote("Simples\n\n- [x] tarefa");
    await waitFor(() => expect(api.saved).toEqual(["Simples\n\n- [x] tarefa"]));
    expect(timeline.filter((t) => t.startsWith("snapshot"))).toEqual([]);
  });

  it("close button saves, then hides (never quits)", async () => {
    recordInvoke();
    const api = fakeApi(note("a", "x"), 50);
    render(<App appearanceApi={fakeLook} api={api} drafts={memDrafts()} />);
    await waitMd("x");
    typeNote("pelo X");
    fireEvent.click(screen.getByLabelText("Esconder (Esc)"));
    await waitFor(() => expect(timeline).toContain("invoke:hide_window"));
    const tl = timeline.filter((t) => !STARTUP_READS.has(t));
    expect(tl).toEqual(["saved:pelo X", "invoke:hide_window"]);
    expect(timeline).not.toContain("invoke:flush_done");
  });
});
