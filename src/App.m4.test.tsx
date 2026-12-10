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
import type { BackupView, DataApi } from "./lib/data";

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



const VIEW: BackupView = {
  entries: [
    { name: "nexnotes-20261209-141230.db", kind: "auto", at: Date.UTC(2026, 11, 9, 14, 12, 30), bytes: 40960 },
    { name: "antes-de-restaurar-20261208-090000.db", kind: "beforeRestore", at: Date.UTC(2026, 11, 8, 9), bytes: 2_200_000 },
  ],
  extraEntries: [],
  extraDir: null,
  error: null,
  extraError: null,
  folder: "C:/dados/backups",
};

function fakeData(over: Partial<DataApi> = {}) {
  return {
    status: vi.fn(async () => VIEW),
    backupNow: vi.fn(async () => VIEW),
    inspect: vi.fn(async () => 12),
    chooseExtra: vi.fn(async () => ({ ...VIEW, extraDir: "D:/OneDrive/NexNotes backups" })),
    clearExtra: vi.fn(async () => VIEW),
    restore: vi.fn(async () => {}),
    exportAll: vi.fn(async () => ({ folder: "D:/NexNotes 2026-12-09 1412", notes: 3, trashed: 1, skipped: [] })),
    importNotes: vi.fn(async () => ({ imported: 2, skipped: [{ file: "foto.md", reason: "não é texto" }] })),
    ...over,
  } satisfies DataApi;
}

function setupData(opts: { failSaves?: boolean; data?: Partial<DataApi> } = {}) {
  const b = backend({ failSaves: opts.failSaves });
  const data = fakeData(opts.data);
  const reload = vi.fn();
  const drafts = memDrafts();
  invoke.mockResolvedValue(undefined);
  render(<App api={b.api} organize={b.organize} drafts={drafts} appearanceApi={look} prefsApi={fakePrefs()} dataApi={data} reload={reload} />);
  return { b, data, reload, drafts };
}

async function openData(edited = false) {
  if (!edited) await waitMd("Nota A");
  ctrl(",");
  fireEvent.click(await screen.findByRole("tab", { name: "Dados" }));
  await screen.findByRole("list", { name: "Backups" });
}

afterEach(() => {
  cleanup();
  invoke.mockReset();
  listeners.clear();
});

describe("M4: backups and restore", () => {
  it("restore asks first (how many notes), saves the open note, then restores and reloads", async () => {
    const { b, data, reload, drafts } = setupData();
    await waitMd("Nota A");
    typeNote("Nota A antes de restaurar");
    await openData(true);
    fireEvent.click(screen.getAllByRole("button", { name: "Restaurar…" })[0]);
    expect(await screen.findByText(/Volta para 12 notas/)).toBeTruthy();
    expect(data.restore).not.toHaveBeenCalled(); // asked first
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Cancelar" })));
    fireEvent.click(screen.getByRole("button", { name: "Restaurar" }));
    await waitFor(() => expect(reload).toHaveBeenCalled());
    expect(data.restore).toHaveBeenCalledWith("nexnotes-20261209-141230.db");
    expect(b.rows.get("a")!.body).toBe("Nota A antes de restaurar"); // saved before the swap
    expect(b.log.at(-1)).toBe("save:a:Nota A antes de restaurar");
    expect(drafts.read()).toBeNull(); // old text cannot come back on top
  });

  it("never restores while the open note cannot be saved", async () => {
    const { data, reload } = setupData({ failSaves: true });
    await waitMd("Nota A");
    typeNote("não salva");
    await openData(true);
    fireEvent.click(screen.getAllByRole("button", { name: "Restaurar…" })[0]);
    fireEvent.click(await screen.findByRole("button", { name: "Restaurar" }));
    expect((await screen.findByRole("alert", {}, { timeout: 8000 })).textContent).toMatch(/ainda não foi salva/);
    expect(data.restore).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
    expect(editorEl().editor.isEditable).toBe(true);
  }, 15_000);

  it("a failed restore gives the editor back and says why", async () => {
    const { reload } = setupData({ data: { restore: vi.fn(async () => Promise.reject({ code: "in_use", message: "o banco de notas está em uso" })) } });
    await openData();
    fireEvent.click(screen.getAllByRole("button", { name: "Restaurar…" })[0]);
    fireEvent.click(await screen.findByRole("button", { name: "Restaurar" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/em uso/);
    expect(reload).not.toHaveBeenCalled();
    await waitFor(() => expect(editorEl().editor.isEditable).toBe(true));
  });

  it("a backup that cannot be read is not offered for restore", async () => {
    setupData({ data: { inspect: vi.fn(async () => Promise.reject({ code: "io", message: "a cópia está danificada" })) } });
    await openData();
    fireEvent.click(screen.getAllByRole("button", { name: "Restaurar…" })[0]);
    expect((await screen.findByRole("alert")).textContent).toMatch(/danificada/);
    expect(screen.queryByRole("button", { name: "Restaurar" })).toBeNull();
  });

  it("shows the last backup, a failed daily backup and the extra folder", async () => {
    const { data } = setupData({ data: { status: vi.fn(async () => ({ ...VIEW, error: "O backup de hoje falhou: disco cheio. O anterior continua guardado." })) } });
    await openData();
    expect(screen.getByText(/Última: 09\/12\/2026/)).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toMatch(/disco cheio/);
    fireEvent.click(screen.getByRole("button", { name: "Escolher pasta…" }));
    expect(await screen.findByText("Cada backup também vai para D:/OneDrive/NexNotes backups.")).toBeTruthy();
    expect(data.chooseExtra).toHaveBeenCalled();
  });
});

describe("M4 review fixes", () => {
  it("Ctrl+N during a restore does nothing (no note can land in between, review R1)", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const { b, data, reload } = setupData({ data: { restore: vi.fn(() => gate) } });
    await openData();
    fireEvent.click(screen.getAllByRole("button", { name: "Restaurar…" })[0]);
    fireEvent.click(await screen.findByRole("button", { name: "Restaurar" }));
    await waitFor(() => expect(data.restore).toHaveBeenCalled());
    fireEvent.keyDown(document.body, { key: "Escape" }); // closes Settings
    ctrl("n");
    await new Promise((r) => setTimeout(r, 50));
    expect(md()).toBe("Nota A"); // no new note was started
    expect(editorEl().editor.isEditable).toBe(false);
    act(() => release());
    await waitFor(() => expect(reload).toHaveBeenCalled());
    expect(b.api.create).not.toHaveBeenCalled();
  });

  it("swapped but not reopened: the screen reloads anyway", async () => {
    const { reload } = setupData({
      data: { restore: vi.fn(async () => Promise.reject({ code: "restored_not_reopened", message: "o backup foi restaurado, mas o banco não abriu de novo" })) },
    });
    await openData();
    fireEvent.click(screen.getAllByRole("button", { name: "Restaurar…" })[0]);
    fireEvent.click(await screen.findByRole("button", { name: "Restaurar" }));
    await waitFor(() => expect(reload).toHaveBeenCalled());
  });

  it("copies that exist only in the extra folder can be restored (a new PC)", async () => {
    const extraOnly = { name: "nexnotes-20261201-080000.db", kind: "auto" as const, at: Date.UTC(2026, 11, 1, 8), bytes: 9000 };
    const { data } = setupData({ data: { status: vi.fn(async () => ({ ...VIEW, entries: [], extraEntries: [extraOnly], extraDir: "D:/OneDrive/NexNotes backups" })) } });
    await openData();
    expect(screen.getByText(/só na pasta extra/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Restaurar…" }));
    await waitFor(() => expect(data.inspect).toHaveBeenCalledWith(extraOnly.name));
  });

  it("an export that could not write some notes says which", async () => {
    setupData({ data: { exportAll: vi.fn(async () => ({ folder: "D:/x", notes: 1, trashed: 0, skipped: [{ file: "CON.md", reason: "não gravou" }] })) } });
    await openData();
    fireEvent.click(screen.getByRole("button", { name: "Exportar tudo…" }));
    expect(await screen.findByText(/Não gravadas: CON\.md \(não gravou\)/)).toBeTruthy();
  });
});

describe("M4: export and import", () => {
  it("export says where and how many; import says how many and what was skipped", async () => {
    setupData();
    await openData();
    fireEvent.click(screen.getByRole("button", { name: "Exportar tudo…" }));
    expect(await screen.findByText("3 notas exportadas (+1 da Lixeira) em D:/NexNotes 2026-12-09 1412.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Importar…" }));
    expect(await screen.findByText(/2 notas importadas\. Pulados: foto\.md \(não é texto\)/)).toBeTruthy();
    expect(screen.getByText(/2 notas importadas\. Elas estão na busca/, { selector: ".notice" })).toBeTruthy();
  });

  it("cancelling a picker changes nothing", async () => {
    setupData({ data: { exportAll: vi.fn(async () => null), importNotes: vi.fn(async () => null) } });
    await openData();
    fireEvent.click(screen.getByRole("button", { name: "Exportar tudo…" }));
    fireEvent.click(screen.getByRole("button", { name: "Importar…" }));
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
