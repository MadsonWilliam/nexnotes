import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const invoke = vi.fn().mockResolvedValue(undefined);
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...a: unknown[]) => invoke(...a) }));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({ onFocusChanged: () => Promise.resolve(() => {}) }),
}));
vi.mock("@tauri-apps/api/event", () => ({ listen: () => Promise.resolve(() => {}) }));
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: vi.fn() }));

import App from "./App";
import type { Editor as TiptapEditor } from "@tiptap/core";
import { getMarkdown } from "./editor/markdown";
import { DEFAULT_APPEARANCE } from "./theme/theme";
import type { Draft, DraftStore } from "./lib/draft";
import type { Bootstrap, Note, NotesApi, OrganizeApi, Version } from "./lib/notes";

type Row = { id: string; body: string; rev: number; pinned: boolean; deleted: boolean; updatedAt: number };

/** In-memory stand-in for the Rust side (rev checks, trash, versions, plain search). */
function backend(initial: Record<string, string>, opts: { lastId?: string } = {}) {
  const rows = new Map<string, Row>();
  const versions: (Version & { noteId: string })[] = [];
  let seq = 0;
  let vseq = 0;
  let clock = 1000;
  const log: string[] = [];
  for (const [id, body] of Object.entries(initial)) rows.set(id, { id, body, rev: 1, pinned: false, deleted: false, updatedAt: ++clock });
  const title = (b: string) => b.split("\n")[0] || "Sem título";
  const toNote = (r: Row): Note => ({ id: r.id, title: title(r.body), body: r.body, pinned: r.pinned, rev: r.rev, createdAt: 0, updatedAt: r.updatedAt });
  const live = (id: string) => {
    const r = rows.get(id);
    if (!r) throw { code: "not_found", message: "nota não encontrada" };
    if (r.deleted) throw { code: "in_trash", message: "na Lixeira" };
    return r;
  };
  let failSaves = false;

  const api: NotesApi = {
    bootstrap: vi.fn(async (): Promise<Bootstrap> => {
      const id = opts.lastId ?? [...rows.keys()][0];
      return { note: id ? toNote(rows.get(id)!) : null, quarantined: null, preMigrationBackup: null, dataFile: "x" };
    }),
    open: vi.fn(async (id: string) => {
      log.push(`open:${id}`);
      return toNote(live(id));
    }),
    create: vi.fn(async (body: string) => {
      const id = `n${++seq}`;
      rows.set(id, { id, body, rev: 1, pinned: false, deleted: false, updatedAt: ++clock });
      log.push(`create:${body}`);
      return toNote(rows.get(id)!);
    }),
    save: vi.fn(async (id: string, body: string, rev: number) => {
      if (failSaves) throw { code: "io", message: "disco cheio" };
      const r = live(id);
      if (r.rev !== rev) throw { code: "conflict", message: "conflito" };
      r.body = body;
      r.rev++;
      r.updatedAt = ++clock;
      log.push(`save:${id}:${body}`);
      return { rev: r.rev, title: title(body), updatedAt: r.updatedAt };
    }),
    snapshot: vi.fn(async () => true),
  };

  const organize: OrganizeApi = {
    search: vi.fn(async (q: string) =>
      [...rows.values()]
        .filter((r) => !r.deleted && r.body.toLowerCase().includes(q.toLowerCase()))
        .map((r) => ({ id: r.id, title: title(r.body), pinned: r.pinned, updatedAt: r.updatedAt, snippet: `${q}` })),
    ),
    titles: vi.fn(async () =>
      [...rows.values()]
        .filter((r) => !r.deleted)
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .map((r) => ({ id: r.id, title: title(r.body), pinned: r.pinned, charCount: r.body.length, updatedAt: r.updatedAt })),
    ),
    pin: vi.fn(async (id: string, pinned: boolean) => {
      live(id).pinned = pinned;
    }),
    duplicate: vi.fn(async (id: string) => api.create(live(id).body)),
    trash: vi.fn(async (id: string) => {
      live(id).deleted = true;
      log.push(`trash:${id}`);
    }),
    trashList: vi.fn(async () => [...rows.values()].filter((r) => r.deleted).map((r) => ({ id: r.id, title: title(r.body), charCount: 0, deletedAt: Date.now() }))),
    restore: vi.fn(async (id: string) => {
      rows.get(id)!.deleted = false;
    }),
    deleteForever: vi.fn(async (id: string) => {
      rows.delete(id);
      log.push(`erase:${id}`);
    }),
    versions: vi.fn(async (id: string) => versions.filter((v) => v.noteId === id)),
    restoreVersion: vi.fn(async (id: string, versionId: number, rev: number) => {
      const r = live(id);
      if (r.rev !== rev) throw { code: "conflict", message: "conflito" };
      const v = versions.find((x) => x.id === versionId)!;
      versions.push({ id: ++vseq + 100, noteId: id, body: r.body, reason: "antes-de-restaurar", createdAt: 0 });
      r.body = v.body;
      r.rev++;
      log.push(`restore:${id}:${versionId}`);
      return { rev: r.rev, title: title(r.body), updatedAt: ++clock };
    }),
  };

  return {
    api,
    organize,
    rows,
    log,
    addVersion: (noteId: string, body: string) => versions.push({ id: ++vseq, noteId, body, reason: "auto", createdAt: Date.now() }),
    failSaves: (f: boolean) => {
      failSaves = f;
    },
  };
}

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

type EditorEl = HTMLElement & { editor: TiptapEditor };
const editorEl = () => screen.getByLabelText("Texto da nota") as EditorEl;
const md = () => getMarkdown(editorEl().editor, null);
const waitMd = (text: string) => waitFor(() => expect(md()).toBe(text));
const typeNote = (text: string) =>
  act(() => {
    editorEl().editor.commands.setContent(text, { contentType: "markdown", emitUpdate: true });
  });
const key = (k: string, extra: Partial<KeyboardEventInit> = {}) =>
  act(() => {
    fireEvent.keyDown(window, { key: k, ctrlKey: true, ...extra });
  });

function renderApp(b: ReturnType<typeof backend>) {
  return render(<App api={b.api} organize={b.organize} drafts={memDrafts()} appearanceApi={look} />);
}

afterEach(() => {
  cleanup();
  invoke.mockReset();
  invoke.mockResolvedValue(undefined);
});

describe("M2: switching notes never loses the previous one", () => {
  it("Ctrl+N saves the open note FIRST, then starts an empty one; typing creates it", async () => {
    const b = backend({ a: "Nota A" });
    renderApp(b);
    await waitMd("Nota A");
    typeNote("Nota A editada");
    key("n");
    await waitMd("");
    expect(b.log).toEqual(["save:a:Nota A editada"]);
    typeNote("Nova nota");
    await waitFor(() => expect(b.log).toContain("create:Nova nota"));
  });

  it("an empty new note never becomes a row", async () => {
    const b = backend({ a: "A" });
    renderApp(b);
    await waitMd("A");
    key("n");
    await waitMd("");
    key("n");
    await new Promise((r) => setTimeout(r, 400));
    expect(b.api.create).not.toHaveBeenCalled();
  });

  it("refuses to switch while the open note cannot be saved (the draft holds one text only)", async () => {
    const b = backend({ a: "A", b: "B" });
    renderApp(b);
    await waitMd("A");
    b.failSaves(true);
    typeNote("A não salva");
    key("n");
    expect(await screen.findByText(/só dá para trocar de nota depois que ela salvar/)).toBeTruthy();
    expect(md()).toBe("A não salva"); // still here, nothing lost
  }, 10_000);

  it("Ctrl+[ and Ctrl+] move between opened notes, saving each before leaving", async () => {
    const b = backend({ a: "Nota A", b: "Nota B" });
    renderApp(b);
    await waitMd("Nota A");
    key("p");
    const input = await screen.findByRole("combobox", { name: "Buscar notas" });
    fireEvent.change(input, { target: { value: "Nota B" } });
    await screen.findByRole("option", { name: /Nota B/ });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitMd("Nota B");
    typeNote("Nota B mudou");
    key("[");
    await waitMd("Nota A");
    expect(b.log).toContain("save:b:Nota B mudou");
    key("]");
    await waitMd("Nota B mudou");
  });
});

describe("M2: search, trash, history", () => {
  it("Ctrl+P shows recent notes and opens one with Enter; it also blocks WebView2's print", async () => {
    const b = backend({ a: "Primeira", b: "Segunda" });
    renderApp(b);
    await waitMd("Primeira");
    const ev = new KeyboardEvent("keydown", { key: "p", ctrlKey: true, cancelable: true, bubbles: true });
    act(() => {
      window.dispatchEvent(ev);
    });
    expect(ev.defaultPrevented).toBe(true);
    const input = await screen.findByRole("combobox", { name: "Buscar notas" });
    await screen.findByRole("option", { name: /Segunda/ });
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "ArrowUp" });
    fireEvent.change(input, { target: { value: "Segunda" } });
    await screen.findByText("Segunda", { selector: "mark" });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitMd("Segunda");
  });

  it("sending the open note to the Trash saves it first, then opens the next note", async () => {
    const b = backend({ a: "Vai pra Lixeira", b: "Fica" }, { lastId: "a" });
    renderApp(b);
    await waitMd("Vai pra Lixeira");
    typeNote("Vai pra Lixeira com texto novo");
    key("k");
    const input = await screen.findByRole("combobox", { name: "Comandos" });
    fireEvent.change(input, { target: { value: "mandar" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitMd("Fica");
    expect(b.log.indexOf("save:a:Vai pra Lixeira com texto novo")).toBeLessThan(b.log.indexOf("trash:a"));
    expect(b.rows.get("a")?.body).toBe("Vai pra Lixeira com texto novo");
  });

  it("the Trash restores, and erasing forever asks first", async () => {
    const b = backend({ a: "Aberta", t: "Na lixeira" });
    b.rows.get("t")!.deleted = true;
    renderApp(b);
    await waitMd("Aberta");
    key("k");
    const input = await screen.findByRole("combobox", { name: "Comandos" });
    fireEvent.change(input, { target: { value: "abrir a lixeira" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await screen.findByText("Na lixeira");
    fireEvent.click(screen.getByRole("button", { name: "Excluir…" }));
    expect(b.organize.deleteForever).not.toHaveBeenCalled(); // asked first
    expect(screen.getByText("Não dá para desfazer.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    fireEvent.click(screen.getByRole("button", { name: "Restaurar" }));
    await waitFor(() => expect(b.rows.get("t")?.deleted).toBe(false));
    expect(b.organize.deleteForever).not.toHaveBeenCalled();
  });

  it("restoring a version saves the current text first and reloads the note", async () => {
    const b = backend({ a: "Atual" });
    b.addVersion("a", "Antiga");
    renderApp(b);
    await waitMd("Atual");
    typeNote("Atual editada");
    key("k");
    const input = await screen.findByRole("combobox", { name: "Comandos" });
    fireEvent.change(input, { target: { value: "historico" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await screen.findByLabelText("Prévia da versão");
    fireEvent.click(screen.getByRole("button", { name: "Restaurar esta versão" }));
    await waitMd("Antiga");
    expect(b.log.indexOf("save:a:Atual editada")).toBeLessThan(b.log.indexOf("restore:a:1"));
    expect(await screen.findByText(/Versão restaurada/)).toBeTruthy();
  });

  it("the editor is read-only while switching: typing then cannot reach the wrong note (review H2)", async () => {
    const b = backend({ a: "Nota A", b: "Nota B" });
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const realOpen = b.api.open;
    b.api.open = vi.fn(async (id: string) => {
      await gate;
      return realOpen(id);
    });
    renderApp(b);
    await waitMd("Nota A");
    key("p");
    const input = await screen.findByRole("combobox", { name: "Buscar notas" });
    fireEvent.change(input, { target: { value: "Nota B" } });
    await screen.findByRole("option", { name: /Nota B/ });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(editorEl().editor.isEditable).toBe(false));
    act(() => release());
    await waitMd("Nota B");
    await waitFor(() => expect(editorEl().editor.isEditable).toBe(true));
    expect(b.rows.get("a")?.body).toBe("Nota A");
  });

  it("opening the note already open leaves the editor editable", async () => {
    const b = backend({ a: "Aberta", b: "Outra" });
    renderApp(b);
    await waitMd("Aberta");
    key("p");
    const input = await screen.findByRole("combobox", { name: "Buscar notas" });
    fireEvent.change(input, { target: { value: "Aberta" } });
    await screen.findByRole("option", { name: /Aberta/ });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(screen.queryByRole("combobox", { name: "Buscar notas" })).toBeNull());
    await new Promise((r) => setTimeout(r, 50));
    expect(editorEl().editor.isEditable).toBe(true);
  });

  it("Ctrl+Shift+P inside the search pins the highlighted row, not the open note (review M1)", async () => {
    const b = backend({ a: "Aberta", b: "Outra" });
    renderApp(b);
    await waitMd("Aberta");
    key("p");
    const input = await screen.findByRole("combobox", { name: "Buscar notas" });
    fireEvent.change(input, { target: { value: "Outra" } });
    await screen.findByRole("option", { name: /Outra/ });
    fireEvent.keyDown(input, { key: "P", ctrlKey: true, shiftKey: true });
    await waitFor(() => expect(b.rows.get("b")?.pinned).toBe(true));
    expect(b.rows.get("a")?.pinned).toBe(false);
  });

  it("erasing forever: focus starts on Cancelar, and confirming erases (review M3)", async () => {
    const b = backend({ a: "Aberta", t: "Na lixeira" });
    b.rows.get("t")!.deleted = true;
    renderApp(b);
    await waitMd("Aberta");
    key("k");
    const input = await screen.findByRole("combobox", { name: "Comandos" });
    fireEvent.change(input, { target: { value: "abrir a lixeira" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await screen.findByText("Na lixeira");
    fireEvent.click(screen.getByRole("button", { name: "Excluir…" }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Cancelar" })));
    fireEvent.click(screen.getByRole("button", { name: "Excluir para sempre" }));
    await waitFor(() => expect(b.log).toContain("erase:t"));
    expect(b.rows.has("a")).toBe(true);
  });

  it("a new note sent to the Trash right after typing is the one that goes (review L11)", async () => {
    const b = backend({ a: "Antiga" });
    renderApp(b);
    await waitMd("Antiga");
    key("n");
    await waitMd("");
    typeNote("Recém-criada");
    key("k");
    const input = await screen.findByRole("combobox", { name: "Comandos" });
    fireEvent.change(input, { target: { value: "mandar" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(b.log.some((l) => l.startsWith("trash:n"))).toBe(true));
    expect(b.rows.get("a")?.deleted).toBe(false);
    expect([...b.rows.values()].find((r) => r.body === "Recém-criada")?.deleted).toBe(true);
  });

  it("pinning from the keyboard (Ctrl+Shift+P)", async () => {
    const b = backend({ a: "Fixar" });
    renderApp(b);
    await waitMd("Fixar");
    key("P", { shiftKey: true });
    await waitFor(() => expect(b.rows.get("a")?.pinned).toBe(true));
  });
});
