import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AutoSaver, type SaveStatus } from "./autosave";
import type { Draft, DraftStore } from "./draft";
import type { Note, Saved } from "./notes";

function memDrafts(): DraftStore & { value: Draft | null } {
  const s = {
    value: null as Draft | null,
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

function note(id: string, body: string, rev = 1): Note {
  return { id, title: body, body, pinned: false, rev, createdAt: 0, updatedAt: 0 };
}

/** Fake backend that behaves like the Rust side (rev checks), with switchable failures. */
function fakeApi() {
  const db = new Map<string, { body: string; rev: number }>();
  let seq = 0;
  let fail: { code: string; message: string } | null = null;
  const calls: string[] = [];
  const api = {
    create: vi.fn(async (body: string): Promise<Note> => {
      calls.push(`create:${body}`);
      if (fail) throw fail;
      const id = `n${++seq}`;
      db.set(id, { body, rev: 1 });
      return note(id, body);
    }),
    save: vi.fn(async (id: string, body: string, rev: number): Promise<Saved> => {
      calls.push(`save:${id}:${body}:${rev}`);
      if (fail) throw fail;
      const row = db.get(id);
      if (!row) throw { code: "not_found", message: "nota não encontrada" };
      if (row.rev !== rev) throw { code: "conflict", message: "a nota mudou" };
      row.body = body;
      row.rev++;
      return { rev: row.rev, title: body, updatedAt: 0 };
    }),
  };
  return {
    api,
    db,
    calls,
    failWith: (f: { code: string; message: string } | null) => {
      fail = f;
    },
  };
}

describe("AutoSaver", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("waits 300 ms after the last keystroke, then saves once", async () => {
    const f = fakeApi();
    const s = new AutoSaver(f.api, { drafts: memDrafts() });
    s.load(null);
    s.change("o");
    s.change("ol");
    s.change("ola");
    await vi.advanceTimersByTimeAsync(299);
    expect(f.calls).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(f.calls).toEqual(["create:ola"]);
    expect(s.noteId).toBe("n1");
  });

  it("never creates a note for blank text", async () => {
    const f = fakeApi();
    const s = new AutoSaver(f.api, { drafts: memDrafts() });
    s.load(null);
    s.change("   \n\t");
    await s.flush();
    expect(f.calls).toEqual([]);
  });

  it("keeps an existing note even when it becomes blank", async () => {
    const f = fakeApi();
    f.db.set("a", { body: "algo", rev: 1 });
    const s = new AutoSaver(f.api, { drafts: memDrafts() });
    s.load(note("a", "algo"));
    s.change("");
    await s.flush();
    expect(f.db.get("a")).toEqual({ body: "", rev: 2 });
  });

  it("typing before a queued save starts is coalesced into one save of the newest text", async () => {
    const f = fakeApi();
    f.db.set("a", { body: "v1", rev: 1 });
    const s = new AutoSaver(f.api, { drafts: memDrafts() });
    s.load(note("a", "v1"));
    s.change("v2");
    const p = s.flush();
    s.change("v3");
    await p;
    await s.flush();
    expect(f.calls).toEqual(["save:a:v3:1"]);
  });

  it("flush saves immediately and skips unchanged text", async () => {
    const f = fakeApi();
    f.db.set("a", { body: "v1", rev: 1 });
    const s = new AutoSaver(f.api, { drafts: memDrafts() });
    s.load(note("a", "v1"));
    await s.flush();
    expect(f.calls).toEqual([]);
    s.change("v2");
    await s.flush();
    expect(f.calls).toEqual(["save:a:v2:1"]);
    await s.flush();
    expect(f.calls).toHaveLength(1);
  });

  it("serialises saves: typing during a slow save is saved after it, with the new rev", async () => {
    const f = fakeApi();
    f.db.set("a", { body: "v1", rev: 1 });
    let release!: () => void;
    const original = f.api.save.getMockImplementation()!;
    f.api.save.mockImplementationOnce(async (id, body, rev) => {
      await new Promise<void>((r) => (release = r));
      return original(id, body, rev);
    });
    const s = new AutoSaver(f.api, { drafts: memDrafts() });
    s.load(note("a", "v1"));
    s.change("v2");
    const first = s.flush();
    await vi.advanceTimersByTimeAsync(0); // the first save is now in flight (slow)
    s.change("v3");
    const second = s.flush();
    await vi.advanceTimersByTimeAsync(0);
    expect(f.api.save).toHaveBeenCalledTimes(1); // the second waits for the first
    release();
    await first;
    await second;
    expect(f.calls).toEqual(["save:a:v2:1", "save:a:v3:2"]);
    expect(f.db.get("a")?.body).toBe("v3");
  });

  it("on failure: keeps the newest text in the emergency draft and retries until it works", async () => {
    const f = fakeApi();
    f.db.set("a", { body: "v1", rev: 1 });
    const drafts = memDrafts();
    const statuses: SaveStatus["kind"][] = [];
    const s = new AutoSaver(f.api, { drafts, onStatus: (st) => statuses.push(st.kind) });
    s.load(note("a", "v1"));

    f.failWith({ code: "io", message: "disco cheio" });
    s.change("importante");
    await s.flush();
    expect(drafts.value).toMatchObject({ noteId: "a", body: "importante" });
    expect(statuses.at(-1)).toBe("error");

    s.change("importante e mais"); // typing while failing updates the draft at once
    expect(drafts.value?.body).toBe("importante e mais");

    f.failWith(null);
    await vi.advanceTimersByTimeAsync(1000);
    await s.flush();
    expect(f.db.get("a")?.body).toBe("importante e mais");
    expect(drafts.value).toBeNull();
    expect(statuses.at(-1)).toBe("saved");
  });

  it("on conflict: never overwrites the stored note, saves our text as a new note", async () => {
    const f = fakeApi();
    f.db.set("a", { body: "versão de outro lugar", rev: 5 });
    const drafts = memDrafts();
    const diverted = vi.fn();
    const created = vi.fn();
    const s = new AutoSaver(f.api, { drafts, onDiverted: diverted, onNoteCreated: created });
    s.load(note("a", "v1", 1)); // stale rev
    s.change("meu texto");
    await s.flush();
    expect(diverted).toHaveBeenCalled();
    expect(drafts.value).toMatchObject({ noteId: null, body: "meu texto" });
    await vi.advanceTimersByTimeAsync(1000);
    await s.flush();
    expect(f.db.get("a")?.body).toBe("versão de outro lugar");
    expect(created).toHaveBeenCalledWith(expect.objectContaining({ body: "meu texto" }));
    expect(s.noteId).not.toBe("a");
  });

  it("a note sent to the Trash elsewhere is not resurrected: text goes to a new note", async () => {
    const f = fakeApi();
    const s = new AutoSaver(f.api, { drafts: memDrafts() });
    s.load(note("sumiu", "x"));
    s.change("x editado");
    await s.flush(); // not_found
    await vi.advanceTimersByTimeAsync(1000);
    await s.flush();
    expect([...f.db.values()].map((r) => r.body)).toEqual(["x editado"]);
  });

  it("load() discards the old note's timers", async () => {
    const f = fakeApi();
    const s = new AutoSaver(f.api, { drafts: memDrafts() });
    s.load(null);
    s.change("rascunho");
    s.load(null);
    await vi.advanceTimersByTimeAsync(1000);
    expect(f.calls).toEqual([]);
  });
});
