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
  listen: (_name: string, h: () => void) => {
    flushHandler = h;
    return Promise.resolve(() => {});
  },
}));

import App, { countChars } from "./App";
import { shouldHideOnKey } from "./lib/window";
import type { Draft, DraftStore } from "./lib/draft";
import type { Bootstrap, Note, NotesApi } from "./lib/notes";

function memDrafts(initial: Draft | null = null): DraftStore & { value: Draft | null } {
  const s = {
    value: initial,
    read: () => s.value,
    write: (d: Draft) => {
      s.value = d;
    },
    clear: () => {
      s.value = null;
    },
  };
  return s;
}

const note = (id: string, body: string, rev = 1): Note => ({ id, title: body, body, pinned: false, rev, createdAt: 0, updatedAt: 0 });

function fakeApi(last: Note | null = null): NotesApi & { saved: string[] } {
  const saved: string[] = [];
  return {
    saved,
    bootstrap: vi.fn(async (): Promise<Bootstrap> => ({ note: last, quarantined: null, preMigrationBackup: null, dataFile: "x" })),
    open: vi.fn(),
    create: vi.fn(async (body: string) => {
      saved.push(body);
      return note("novo", body);
    }),
    save: vi.fn(async (_id: string, body: string, rev: number) => {
      saved.push(body);
      return { rev: rev + 1, title: body, updatedAt: 0 };
    }),
  };
}

afterEach(() => {
  cleanup();
  invoke.mockReset();
  invoke.mockResolvedValue(undefined);
  vi.useRealTimers();
});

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
    render(<App api={fakeApi()} drafts={memDrafts()} />);
    expect(screen.getByText("Nova nota")).toBeTruthy();
    await waitFor(() => expect((screen.getByLabelText("Texto da nota") as HTMLTextAreaElement).readOnly).toBe(false));
    expect(screen.getByText("0 caracteres")).toBeTruthy();
  });

  it("opens on the last note", async () => {
    render(<App api={fakeApi(note("a", "Última nota\ncorpo"))} drafts={memDrafts()} />);
    expect(await screen.findByText("Última nota")).toBeTruthy();
    expect((screen.getByLabelText("Texto da nota") as HTMLTextAreaElement).value).toBe("Última nota\ncorpo");
  });

  it("uses the first line as the title and saves after typing", async () => {
    const api = fakeApi();
    render(<App api={api} drafts={memDrafts()} />);
    const area = screen.getByLabelText("Texto da nota") as HTMLTextAreaElement;
    await waitFor(() => expect(area.readOnly).toBe(false));
    fireEvent.change(area, { target: { value: "Primeira linha é título\nola tudo bem ?" } });
    expect(screen.getByText("Primeira linha é título")).toBeTruthy();
    await waitFor(() => expect(api.saved).toEqual(["Primeira linha é título\nola tudo bem ?"]));
    expect(await screen.findByText(/Salvo/)).toBeTruthy();
  });

  it("losing focus saves at once (no 300 ms wait)", async () => {
    const api = fakeApi(note("a", "x"));
    render(<App api={api} drafts={memDrafts()} />);
    const area = (await screen.findByDisplayValue("x")) as HTMLTextAreaElement;
    vi.useFakeTimers();
    fireEvent.change(area, { target: { value: "x editado" } });
    await act(async () => {
      focusHandler?.({ payload: false });
      await Promise.resolve();
    });
    vi.useRealTimers();
    await waitFor(() => expect(api.saved).toEqual(["x editado"]));
  });

  it("Esc saves first, then asks Rust to hide the window", async () => {
    const api = fakeApi(note("a", "x"));
    render(<App api={api} drafts={memDrafts()} />);
    const area = await screen.findByDisplayValue("x");
    fireEvent.change(area, { target: { value: "antes de esconder" } });
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(invoke).toHaveBeenCalledWith("hide_window"));
    expect(api.saved).toEqual(["antes de esconder"]);
  });

  it("quit from the tray: saves, then confirms with flush_done", async () => {
    const api = fakeApi(note("a", "x"));
    render(<App api={api} drafts={memDrafts()} />);
    const area = await screen.findByDisplayValue("x");
    fireEvent.change(area, { target: { value: "antes de sair" } });
    await act(async () => flushHandler?.());
    await waitFor(() => expect(invoke).toHaveBeenCalledWith("flush_done"));
    expect(api.saved).toEqual(["antes de sair"]);
  });

  it("re-applies an emergency draft on open and saves it", async () => {
    const api = fakeApi(note("a", "velho"));
    const drafts = memDrafts({ noteId: "a", body: "texto que não salvou", at: 1 });
    render(<App api={api} drafts={drafts} />);
    expect(await screen.findByDisplayValue("texto que não salvou")).toBeTruthy();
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
    render(<App api={api} drafts={drafts} />);
    const area = await screen.findByDisplayValue("x");
    fireEvent.change(area, { target: { value: "não perder" } });
    expect(await screen.findByText(/Não salvo/)).toBeTruthy();
    expect(drafts.value).toMatchObject({ noteId: "a", body: "não perder" });
  });

  it("shows why the shortcut is not working", async () => {
    invoke.mockImplementation((cmd: string) =>
      Promise.resolve(cmd === "hotkey_status" ? { shortcut: "Alt+/", error: "O atalho Alt+/ já está sendo usado" } : undefined),
    );
    render(<App api={fakeApi()} drafts={memDrafts()} />);
    expect((await screen.findByRole("alert")).textContent).toContain("já está sendo usado");
  });

  it("shows no warning when the shortcut is registered", async () => {
    invoke.mockImplementation((cmd: string) =>
      Promise.resolve(cmd === "hotkey_status" ? { shortcut: "Alt+/", error: null } : undefined),
    );
    render(<App api={fakeApi()} drafts={memDrafts()} />);
    await screen.findByText("Nova nota");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("close button saves and hides instead of quitting", async () => {
    render(<App api={fakeApi()} drafts={memDrafts()} />);
    fireEvent.click(screen.getByLabelText("Esconder (Esc)"));
    await waitFor(() => expect(invoke).toHaveBeenCalledWith("hide_window"));
  });
});
