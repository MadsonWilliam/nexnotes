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
import type { Available, UpdateApi } from "./lib/update";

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




const V2: Available = { version: "1.0.1", current: "1.0.0", notes: "Correções" };

function fakeUpdate(over: Partial<UpdateApi> = {}) {
  return {
    check: vi.fn(async () => V2),
    pending: vi.fn(async () => null),
    install: vi.fn(async () => {}),
    ...over,
  } satisfies UpdateApi;
}

function setupUpdate(opts: { failSaves?: boolean; update?: Partial<UpdateApi> } = {}) {
  const b = backend({ failSaves: opts.failSaves });
  const update = fakeUpdate(opts.update);
  invoke.mockResolvedValue(undefined);
  render(<App api={b.api} organize={b.organize} drafts={memDrafts()} appearanceApi={look} prefsApi={fakePrefs()} updateApi={update} />);
  return { b, update };
}

afterEach(() => {
  cleanup();
  invoke.mockReset();
  listeners.clear();
});

describe("M5 accessibility fixes", () => {
  it("row actions in the search are not Tab stops nor part of the option name; pinned is spoken", async () => {
    const b = backend();
    const organize = {
      ...b.organize,
      titles: vi.fn(async () => [{ id: "a", title: "Nota A", pinned: true, charCount: 6, updatedAt: 1 }]),
      search: vi.fn(async () => []),
    } as unknown as typeof b.organize;
    invoke.mockResolvedValue(undefined);
    render(<App api={b.api} organize={organize} drafts={memDrafts()} appearanceApi={look} prefsApi={fakePrefs()} updateApi={fakeUpdate()} />);
    await waitMd("Nota A");
    ctrl("p");
    await waitFor(() => expect(screen.getAllByRole("option").length).toBeGreaterThan(0));
    const option = screen.getAllByRole("option")[0];
    expect(option.textContent).toMatch(/^Fixada: Nota A/);
    expect(option.querySelector(".nn-palette-actions")?.getAttribute("aria-hidden")).toBe("true");
    expect(option.textContent).not.toMatch(/Lixeira/);
    for (const btn of option.querySelectorAll("button")) expect(btn.getAttribute("tabindex")).toBe("-1");
  });

  it("closing a notice gives the keyboard back to the note", async () => {
    setupUpdate({ update: { pending: vi.fn(async () => V2) } });
    await waitMd("Nota A");
    fireEvent.click(await screen.findByRole("button", { name: "Depois" }));
    await waitFor(() => expect(editorEl().editor.view.hasFocus()).toBe(true));
  });
});

describe("M5: updates", () => {
  it("an update found by Rust shows a notice; installing saves the open note first", async () => {
    const { b, update } = setupUpdate({ update: { pending: vi.fn(async () => V2) } });
    await waitMd("Nota A");
    typeNote("Nota A antes de atualizar");
    expect(await screen.findByText(/Versão 1.0.1 disponível \(você usa a 1.0.0\)/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Atualizar agora" }));
    await waitFor(() => expect(update.install).toHaveBeenCalled());
    expect(b.rows.get("a")!.body).toBe("Nota A antes de atualizar");
  });

  it("never installs while the open note cannot be saved", async () => {
    const { update } = setupUpdate({ failSaves: true, update: { pending: vi.fn(async () => V2) } });
    await waitMd("Nota A");
    typeNote("não salva");
    fireEvent.click(await screen.findByRole("button", { name: "Atualizar agora" }));
    expect(await screen.findByText(/ainda não foi salva\. Atualize depois/, {}, { timeout: 8000 })).toBeTruthy();
    expect(update.install).not.toHaveBeenCalled();
  }, 15_000);

  it("a failed install says why and keeps working", async () => {
    setupUpdate({ update: { pending: vi.fn(async () => V2), install: vi.fn(async () => Promise.reject({ code: "update", message: "assinatura inválida" })) } });
    await waitMd("Nota A");
    fireEvent.click(await screen.findByRole("button", { name: "Atualizar agora" }));
    expect(await screen.findByText(/Não foi possível atualizar: assinatura inválida/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Atualizar agora" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("the editor is read-only while the update downloads (review S3)", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const { update } = setupUpdate({ update: { pending: vi.fn(async () => V2), install: vi.fn(() => gate) } });
    await waitMd("Nota A");
    fireEvent.click(await screen.findByRole("button", { name: "Atualizar agora" }));
    await waitFor(() => expect(update.install).toHaveBeenCalled());
    expect(editorEl().editor.isEditable).toBe(false);
    ctrl("n");
    await new Promise((r) => setTimeout(r, 30));
    expect(md()).toBe("Nota A"); // no new note during the update
    act(() => release());
  });

  it("the event from Rust shows the notice; 'Depois' hides it", async () => {
    setupUpdate();
    await waitMd("Nota A");
    await waitFor(() => expect(listeners.has("nexnotes://update")).toBe(true));
    await act(async () => listeners.get("nexnotes://update")!({ payload: V2 }));
    expect(screen.getByText(/Versão 1.0.1 disponível/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Depois" }));
    expect(screen.queryByText(/Versão 1.0.1 disponível/)).toBeNull();
  });

  it("Settings > Sistema: 'Procurar atualização' says when it is up to date", async () => {
    setupUpdate({ update: { check: vi.fn(async () => null) } });
    await waitMd("Nota A");
    ctrl(",");
    fireEvent.click(await screen.findByRole("tab", { name: "Sistema" }));
    expect((screen.getByRole("switch", { name: "Procurar atualização uma vez por dia" }) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Procurar atualização" }));
    expect(await screen.findByText("Você já está na versão mais nova.")).toBeTruthy();
  });
});

describe("v1.1: welcome screen", () => {
  function setupWelcome(firstRun: boolean) {
    const b = backend();
    const prefs = fakePrefs();
    prefs.native.mockResolvedValue({ ...NATIVE, firstRun });
    prefs.finishOnboarding.mockResolvedValue({ ...NATIVE, firstRun: false });
    // Like Rust: the flag stays until the welcome screen is finished.
    prefs.setHotkeys.mockImplementation(async (h) => ({ ...NATIVE, firstRun, hotkeys: h }));
    prefs.setSystem.mockImplementation(async (sys) => ({ ...NATIVE, firstRun, system: sys }));
    invoke.mockResolvedValue(undefined);
    render(<App api={b.api} organize={b.organize} drafts={memDrafts()} appearanceApi={look} prefsApi={prefs} updateApi={fakeUpdate()} />);
    return { prefs };
  }

  it("opens by itself on the first start; the shortcut, lightness and options steps; closing never shows it again", async () => {
    const { prefs } = setupWelcome(true);
    expect(await screen.findByText(/Bem-vindo ao NexNotes/)).toBeTruthy();
    expect(screen.getByText("Alt+/", { selector: "kbd" })).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Prefere outro atalho/), { target: { value: "Ctrl+Alt+N" } });
    fireEvent.click(screen.getByRole("button", { name: "Usar" }));
    await waitFor(() => expect(prefs.setHotkeys).toHaveBeenCalledWith({ global: "Ctrl+Alt+N", capture: null }));
    fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
    expect(screen.getByRole("table")).toBeTruthy();
    expect(screen.getByText(/Bloco de Notas do Windows 11/)).toBeTruthy();
    fireEvent.click(screen.getByRole("switch", { name: "Modo econômico" }));
    await waitFor(() => expect(prefs.setSystem).toHaveBeenCalledWith(expect.objectContaining({ economy: true })));
    fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
    fireEvent.click(screen.getByRole("button", { name: "Começar a escrever" }));
    await waitFor(() => expect(prefs.finishOnboarding).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByText(/Bem-vindo ao NexNotes/)).toBeNull());
  });

  it("does not open by itself after the first start, but the menu opens it", async () => {
    setupWelcome(false);
    await waitMd("Nota A");
    expect(screen.queryByText(/Bem-vindo ao NexNotes/)).toBeNull();
    ctrl("k");
    const input = await screen.findByRole("combobox", { name: "Comandos" });
    fireEvent.change(input, { target: { value: "boas-vindas" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(await screen.findByText(/Bem-vindo ao NexNotes/)).toBeTruthy();
  });

  it("a shortcut held by another program is explained on the first screen", async () => {
    const b = backend();
    const prefs = fakePrefs();
    prefs.native.mockResolvedValue({ ...NATIVE, firstRun: true, global: { shortcut: "Alt+/", error: "O atalho Alt+/ já está sendo usado por outro programa (por exemplo, o Raycast)." } });
    invoke.mockResolvedValue(undefined);
    render(<App api={b.api} organize={b.organize} drafts={memDrafts()} appearanceApi={look} prefsApi={prefs} updateApi={fakeUpdate()} />);
    expect(await screen.findByText(/já está sendo usado por outro programa.*Escolha outro atalho abaixo/)).toBeTruthy();
  });
});

describe("v1.1.2 text size and heading shortcuts", () => {
  it("Ctrl + = / - / 0 and Ctrl + wheel change and save the text size, with a short hint", async () => {
    look.save.mockClear();
    setupUpdate();
    await waitMd("Nota A");
    ctrl("=");
    expect((await screen.findByText("Texto: 16 px")).getAttribute("role")).toBe("status");
    expect(document.documentElement.style.getPropertyValue("--nn-text-size")).toBe("16px");
    ctrl("+", true);
    ctrl("-");
    ctrl("-");
    await waitFor(() => expect(screen.getByText("Texto: 15 px")).toBeTruthy());
    act(() => {
      fireEvent.wheel(window, { deltaY: -100, ctrlKey: true });
    });
    await waitFor(() => expect(screen.getByText("Texto: 16 px")).toBeTruthy());
    ctrl("0");
    await waitFor(() => expect(screen.getByText("Texto: 15 px")).toBeTruthy());
    expect(look.save).toHaveBeenLastCalledWith(expect.objectContaining({ fontSize: 15 }));
    expect((look.save.mock.calls as unknown as [{ fontSize: number }][]).map((c) => c[0].fontSize)).toEqual([16, 17, 16, 15, 16, 15]);
  });

  it("AltGr (Ctrl + Alt) never changes the size", async () => {
    look.save.mockClear();
    setupUpdate();
    await waitMd("Nota A");
    act(() => {
      fireEvent.keyDown(window, { key: "=", ctrlKey: true, altKey: true });
    });
    expect(look.save).not.toHaveBeenCalled();
  });

  it("Ctrl + Shift + 1/2/3 (\"!@#\" on ABNT2) toggle headings; the same keys turn them back into text", async () => {
    setupUpdate();
    await waitMd("Nota A");
    const dom = editorEl();
    act(() => {
      dom.editor.commands.focus("end");
    });
    act(() => {
      fireEvent.keyDown(dom, { key: "@", ctrlKey: true, shiftKey: true });
    });
    await waitMd("## Nota A");
    act(() => {
      fireEvent.keyDown(dom, { key: "!", ctrlKey: true, shiftKey: true });
    });
    await waitMd("# Nota A");
    act(() => {
      fireEvent.keyDown(dom, { key: "!", ctrlKey: true, shiftKey: true });
    });
    await waitMd("Nota A");
    act(() => {
      fireEvent.keyDown(dom, { key: "#", ctrlKey: true, shiftKey: true, altKey: true });
    });
    await waitMd("Nota A");
  });
});
