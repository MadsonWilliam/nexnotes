import { describe, expect, it, vi } from "vitest";
import { startup } from "./startup";
import type { Draft, DraftStore } from "./draft";
import type { Bootstrap, Note } from "./notes";

function drafts(initial: Draft | null): DraftStore & { value: Draft | null } {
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

const n = (id: string, body: string): Note => ({ id, title: body, body, pinned: false, rev: 1, createdAt: 0, updatedAt: 0 });
const boot = (note: Note | null, extra: Partial<Bootstrap> = {}): Bootstrap => ({
  note,
  quarantined: null,
  preMigrationBackup: null,
  dataFile: "x",
  ...extra,
});

describe("startup", () => {
  it("opens the last note", async () => {
    const api = { bootstrap: vi.fn(async () => boot(n("a", "última"))), open: vi.fn() };
    const s = await startup(api, drafts(null));
    expect(s).toMatchObject({ note: { id: "a" }, text: "última", recovered: false, notices: [], storageOk: true });
  });

  it("starts empty when there are no notes", async () => {
    const api = { bootstrap: vi.fn(async () => boot(null)), open: vi.fn() };
    expect(await startup(api, drafts(null))).toMatchObject({ note: null, text: "", recovered: false });
  });

  it("re-applies an unsaved draft of the same note", async () => {
    const api = { bootstrap: vi.fn(async () => boot(n("a", "antigo"))), open: vi.fn() };
    const s = await startup(api, drafts({ noteId: "a", body: "novo não salvo", at: 1 }));
    expect(s).toMatchObject({ note: { id: "a" }, text: "novo não salvo", recovered: true });
    expect(s.notices.join()).toContain("Recuperamos");
  });

  it("opens the draft's note when it is not the last one", async () => {
    const api = { bootstrap: vi.fn(async () => boot(n("a", "A"))), open: vi.fn(async () => n("b", "B")) };
    const s = await startup(api, drafts({ noteId: "b", body: "B editado", at: 1 }));
    expect(api.open).toHaveBeenCalledWith("b");
    expect(s).toMatchObject({ note: { id: "b" }, text: "B editado", recovered: true });
  });

  it("a draft whose note is gone becomes a new note", async () => {
    const api = {
      bootstrap: vi.fn(async () => boot(n("a", "A"))),
      open: vi.fn(async () => {
        throw { code: "not_found", message: "x" };
      }),
    };
    const s = await startup(api, drafts({ noteId: "b", body: "órfão", at: 1 }));
    expect(s).toMatchObject({ note: null, detachedNoteId: null, text: "órfão", recovered: true });
  });

  // Review E02: a temporary error is not "gone": keep the link to the note.
  it("a temporary error opening the draft's note keeps the link (no duplicate note)", async () => {
    const api = {
      bootstrap: vi.fn(async () => boot(n("a", "A"))),
      open: vi.fn(async () => {
        throw { code: "in_use", message: "ocupado" };
      }),
    };
    const s = await startup(api, drafts({ noteId: "b", body: "B editado", at: 1 }));
    expect(s).toMatchObject({ note: null, detachedNoteId: "b", text: "B editado", recovered: true });
  });

  it("a draft with no note (never saved) stays a new note", async () => {
    const api = { bootstrap: vi.fn(async () => boot(n("a", "A"))), open: vi.fn() };
    const s = await startup(api, drafts({ noteId: null, body: "nunca salvo", at: 1 }));
    expect(s).toMatchObject({ note: null, text: "nunca salvo", recovered: true });
  });

  it("drops a draft that was saved after all", async () => {
    const d = drafts({ noteId: "a", body: "igual", at: 1 });
    const api = { bootstrap: vi.fn(async () => boot(n("a", "igual"))), open: vi.fn() };
    const s = await startup(api, d);
    expect(s.recovered).toBe(false);
    expect(d.value).toBeNull();
  });

  it("database unavailable: says so, keeps the draft text, never throws", async () => {
    const api = {
      bootstrap: vi.fn(async () => {
        throw { code: "unavailable", message: "sem permissão" };
      }),
      open: vi.fn(),
    };
    const s = await startup(api, drafts({ noteId: "a", body: "texto salvo localmente", at: 1 }));
    expect(s.storageOk).toBe(false);
    expect(s.text).toBe("texto salvo localmente");
    expect(s.detachedNoteId).toBe("a"); // saved back into note "a" once storage returns
    expect(s.notices[0]).toContain("sem permissão");
    expect(api.open).not.toHaveBeenCalled();
  });

  it("tells the user where a damaged file was kept", async () => {
    const api = { bootstrap: vi.fn(async () => boot(null, { quarantined: "C:\\dados\\nexnotes.corrompido-1.db" })), open: vi.fn() };
    const s = await startup(api, drafts(null));
    expect(s.notices[0]).toContain("nexnotes.corrompido-1.db");
  });
});
