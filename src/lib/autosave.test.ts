import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AutoSaver, type SaveStatus } from "./autosave";
import type { Draft, DraftStore } from "./draft";
import type { Note, Saved } from "./notes";

type MemDrafts = DraftStore & { value: Draft | null; writes: Draft[]; failWrites: boolean };

function memDrafts(): MemDrafts {
  const s: MemDrafts = {
    value: null,
    writes: [],
    failWrites: false,
    read: () => s.value,
    write: (d) => {
      if (s.failWrites) return false;
      s.value = d;
      s.writes.push(d);
      return true;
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

type Err = { code: string; message: string };

/** Fake backend that behaves like the Rust side (rev checks), with switchable failures. */
function fakeApi() {
  const db = new Map<string, { body: string; rev: number }>();
  let seq = 0;
  let fail: Err | null = null;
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
    open: vi.fn(async (id: string): Promise<Note> => {
      calls.push(`open:${id}`);
      if (fail) throw fail;
      const row = db.get(id);
      if (!row) throw { code: "not_found", message: "nota não encontrada" };
      return note(id, row.body, row.rev);
    }),
    snapshot: vi.fn(async (id: string, body: string): Promise<boolean> => {
      calls.push(`snapshot:${id}:${body}`);
      if (fail) throw fail;
      return true;
    }),
  };
  return {
    api,
    db,
    calls,
    failWith: (f: Err | null) => {
      fail = f;
    },
  };
}

const IO_ERROR = { code: "io", message: "disco cheio" };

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

  it("never creates a note for blank text (including BOM/NEL)", async () => {
    const f = fakeApi();
    const s = new AutoSaver(f.api, { drafts: memDrafts() });
    s.load(null);
    s.change("   \n\t﻿\u0085");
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

  // Review E02, High: a save cut short (app closed mid-save) must not lose the text.
  it("writes the emergency draft BEFORE sending each save, and clears it only after success", async () => {
    const f = fakeApi();
    f.db.set("a", { body: "v1", rev: 1 });
    const drafts = memDrafts();
    let release!: () => void;
    const original = f.api.save.getMockImplementation()!;
    f.api.save.mockImplementationOnce(async (id, body, rev) => {
      await new Promise<void>((r) => (release = r));
      return original(id, body, rev);
    });
    const s = new AutoSaver(f.api, { drafts });
    s.load(note("a", "v1"));
    s.change("texto no meio da gravação");
    const p = s.flush();
    await vi.advanceTimersByTimeAsync(0);
    // The process could die right now: the text is already on disk as a draft.
    expect(drafts.value).toMatchObject({ noteId: "a", body: "texto no meio da gravação" });
    release();
    await p;
    expect(drafts.value).toBeNull();
  });

  // Review E02, Low: a finished older save must not erase the draft of newer typing.
  it("a successful older save keeps the draft of newer, unsaved typing", async () => {
    const f = fakeApi();
    f.db.set("a", { body: "v1", rev: 1 });
    const drafts = memDrafts();
    let release!: () => void;
    const original = f.api.save.getMockImplementation()!;
    f.api.save.mockImplementationOnce(async (id, body, rev) => {
      await new Promise<void>((r) => (release = r));
      return original(id, body, rev);
    });
    const s = new AutoSaver(f.api, { drafts });
    s.load(note("a", "v1"));
    s.change("T1");
    const p = s.flush();
    await vi.advanceTimersByTimeAsync(0);
    s.change("T2"); // typed while T1 is being saved
    release();
    await p;
    expect(drafts.value?.body).toBe("T2");
    await vi.advanceTimersByTimeAsync(300); // debounce saves T2
    expect(f.db.get("a")?.body).toBe("T2");
    expect(drafts.value).toBeNull();
  });

  // Review E02: retries must happen on their own (no manual flush), with backoff.
  it("retries a failed save on its own, backing off, until it works", async () => {
    const f = fakeApi();
    f.db.set("a", { body: "v1", rev: 1 });
    const drafts = memDrafts();
    const statuses: SaveStatus[] = [];
    const s = new AutoSaver(f.api, { drafts, onStatus: (st) => statuses.push(st) });
    s.load(note("a", "v1"));

    f.failWith(IO_ERROR);
    s.change("importante");
    await vi.advanceTimersByTimeAsync(300); // debounce -> 1st attempt fails
    expect(f.api.save).toHaveBeenCalledTimes(1);
    expect(statuses.at(-1)).toMatchObject({ kind: "error", retrying: true });
    expect(drafts.value?.body).toBe("importante");

    await vi.advanceTimersByTimeAsync(1000); // 2nd attempt (1 s later) fails
    expect(f.api.save).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1000); // backoff is now 2 s: nothing yet
    expect(f.api.save).toHaveBeenCalledTimes(2);

    s.change("importante e mais"); // typing while failing updates the draft at once
    expect(drafts.value?.body).toBe("importante e mais");

    f.failWith(null);
    await vi.advanceTimersByTimeAsync(1000); // the 2 s retry (debounce also fired) saves it
    expect(f.db.get("a")?.body).toBe("importante e mais");
    expect(drafts.value).toBeNull();
    expect(statuses.at(-1)?.kind).toBe("saved");
  });

  it("on conflict: never overwrites the stored note, saves our text as a new note (by itself)", async () => {
    const f = fakeApi();
    f.db.set("a", { body: "versão de outro lugar", rev: 5 });
    const drafts = memDrafts();
    const diverted = vi.fn();
    const created = vi.fn();
    const s = new AutoSaver(f.api, { drafts, onDiverted: diverted, onNoteCreated: created });
    s.load(note("a", "v1", 1)); // stale rev
    s.change("meu texto");
    await vi.advanceTimersByTimeAsync(300);
    expect(diverted).toHaveBeenCalled();
    expect(drafts.value).toMatchObject({ noteId: null, body: "meu texto" });
    await vi.advanceTimersByTimeAsync(1000); // retry, by timer
    expect(f.db.get("a")?.body).toBe("versão de outro lugar");
    expect(created).toHaveBeenCalledWith(expect.objectContaining({ body: "meu texto" }));
    expect(s.noteId).not.toBe("a");
  });

  it("a note sent to the Trash elsewhere is not resurrected: text goes to a new note", async () => {
    const f = fakeApi();
    const s = new AutoSaver(f.api, { drafts: memDrafts() });
    s.load(note("sumiu", "x"));
    s.change("x editado");
    await vi.advanceTimersByTimeAsync(300 + 1000);
    expect([...f.db.values()].map((r) => r.body)).toEqual(["x editado"]);
  });

  // Review E02: permanent errors must not retry forever.
  it("a permanent error (too large) stops retrying, keeps the draft and says why", async () => {
    const f = fakeApi();
    f.db.set("a", { body: "v1", rev: 1 });
    const drafts = memDrafts();
    const statuses: SaveStatus[] = [];
    const s = new AutoSaver(f.api, { drafts, onStatus: (st) => statuses.push(st) });
    s.load(note("a", "v1"));
    f.failWith({ code: "too_large", message: "a nota passou do limite" });
    s.change("enorme");
    await vi.advanceTimersByTimeAsync(300 + 60_000);
    expect(f.api.save).toHaveBeenCalledTimes(1);
    expect(statuses.at(-1)).toMatchObject({ kind: "error", retrying: false, message: "a nota passou do limite" });
    expect(drafts.value?.body).toBe("enorme");
  });

  // Review E02, Low: error indicator stuck after a divert with blank text.
  it("clears the error once nothing is left to save (blank text after a divert)", async () => {
    const f = fakeApi();
    const statuses: SaveStatus[] = [];
    const s = new AutoSaver(f.api, { drafts: memDrafts(), onStatus: (st) => statuses.push(st) });
    s.load(note("sumiu", "x"));
    s.change(""); // cleared the note, which no longer exists
    await vi.advanceTimersByTimeAsync(300);
    expect(statuses.at(-1)?.kind).toBe("error");
    await vi.advanceTimersByTimeAsync(1000);
    expect(statuses.at(-1)?.kind).toBe("idle");
    expect(f.api.create).not.toHaveBeenCalled();
  });

  it("tells the user when even the emergency copy could not be written", async () => {
    const f = fakeApi();
    f.db.set("a", { body: "v1", rev: 1 });
    const drafts = memDrafts();
    drafts.failWrites = true;
    const statuses: SaveStatus[] = [];
    const s = new AutoSaver(f.api, { drafts, onStatus: (st) => statuses.push(st) });
    s.load(note("a", "v1"));
    f.failWith(IO_ERROR);
    s.change("x");
    await vi.advanceTimersByTimeAsync(300);
    const last = statuses.at(-1);
    expect(last?.kind === "error" && last.message).toContain("cópia de emergência");
  });

  it("protect() copies unsaved text to the draft synchronously", () => {
    const f = fakeApi();
    const drafts = memDrafts();
    const s = new AutoSaver(f.api, { drafts });
    s.load(note("a", "salvo"));
    expect(s.protect()).toBe(true);
    expect(drafts.writes).toHaveLength(0); // nothing unsaved: nothing written
    s.change("ainda não salvo");
    expect(s.protect()).toBe(true);
    expect(drafts.value).toMatchObject({ noteId: "a", body: "ainda não salvo" });
  });

  // Review E02, Low: storage down at startup must not lose the note's identity.
  it("text of a note that could not be opened yet is saved back into THAT note when storage returns", async () => {
    const f = fakeApi();
    f.db.set("a", { body: "original", rev: 3 });
    const drafts = memDrafts();
    const s = new AutoSaver(f.api, { drafts });
    f.failWith({ code: "unavailable", message: "banco travado" });
    s.load(null, "a");
    s.change("original editado");
    await vi.advanceTimersByTimeAsync(300);
    expect(drafts.value).toMatchObject({ noteId: "a" }); // link kept
    f.failWith(null);
    await vi.advanceTimersByTimeAsync(1000);
    expect(f.db.get("a")).toEqual({ body: "original editado", rev: 4 });
    expect(f.api.create).not.toHaveBeenCalled();
  });

  it("if that note is gone for good, the text becomes a new note", async () => {
    const f = fakeApi();
    const diverted = vi.fn();
    const s = new AutoSaver(f.api, { drafts: memDrafts(), onDiverted: diverted });
    s.load(null, "apagada");
    s.change("texto");
    await vi.advanceTimersByTimeAsync(300);
    expect(diverted).toHaveBeenCalled();
    expect([...f.db.values()].map((r) => r.body)).toEqual(["texto"]);
  });

  // M1 safety net: the editor would rewrite the stored text; keep it first.
  it("keeps the stored original as a version BEFORE the first overwrite, once", async () => {
    const f = fakeApi();
    f.db.set("a", { body: "5*3", rev: 1 });
    const s = new AutoSaver(f.api, { drafts: memDrafts() });
    s.load(note("a", "5*3"));
    s.preserveOriginal("5*3");
    s.change("5\\*3 e mais");
    await vi.advanceTimersByTimeAsync(300);
    s.change("5\\*3 e mais ainda");
    await vi.advanceTimersByTimeAsync(300);
    expect(f.calls).toEqual(["snapshot:a:5*3", "save:a:5\\*3 e mais:1", "save:a:5\\*3 e mais ainda:2"]);
  });

  it("if keeping the original fails, the note is NOT overwritten (retried later)", async () => {
    const f = fakeApi();
    f.db.set("a", { body: "original", rev: 1 });
    const drafts = memDrafts();
    const s = new AutoSaver(f.api, { drafts });
    s.load(note("a", "original"));
    s.preserveOriginal("original");
    f.api.snapshot.mockRejectedValueOnce({ code: "io", message: "disco cheio" });
    s.change("novo");
    await vi.advanceTimersByTimeAsync(300);
    expect(f.db.get("a")?.body).toBe("original");
    expect(drafts.value?.body).toBe("novo"); // the new text is safe in the draft
    await vi.advanceTimersByTimeAsync(1000);
    expect(f.api.snapshot).toHaveBeenCalledTimes(2); // failed once, retried
    expect(f.db.get("a")?.body).toBe("novo");
  });

  it("several texts to keep are all kept, in order, before the overwrite (review L1)", async () => {
    const f = fakeApi();
    f.db.set("a", { body: "guardado", rev: 1 });
    const s = new AutoSaver(f.api, { drafts: memDrafts() });
    s.load(note("a", "guardado"));
    s.preserveOriginal("guardado");
    s.preserveOriginal("rascunho recuperado");
    s.preserveOriginal("guardado"); // duplicates are ignored
    s.change("novo");
    await vi.advanceTimersByTimeAsync(300);
    expect(f.calls).toEqual(["snapshot:a:guardado", "snapshot:a:rascunho recuperado", "save:a:novo:1"]);
  });

  it("only loading a note never writes anything", async () => {
    const f = fakeApi();
    f.db.set("a", { body: "x", rev: 1 });
    const s = new AutoSaver(f.api, { drafts: memDrafts() });
    s.load(note("a", "x"));
    s.preserveOriginal("x");
    await vi.advanceTimersByTimeAsync(5000);
    await s.flush();
    expect(f.calls).toEqual([]);
  });

  // M2: switching notes is only allowed when this is true.
  it("isSettled: only when everything typed is really stored", async () => {
    const f = fakeApi();
    f.db.set("a", { body: "x", rev: 1 });
    const s = new AutoSaver(f.api, { drafts: memDrafts() });
    s.load(note("a", "x"));
    expect(s.isSettled()).toBe(true);
    s.change("y");
    expect(s.isSettled()).toBe(false); // pending
    await s.flush();
    expect(s.isSettled()).toBe(true);
    expect(s.currentRev).toBe(2);
    f.failWith(IO_ERROR);
    s.change("z");
    await s.flush();
    expect(s.isSettled()).toBe(false); // failing: text only in the draft
    f.failWith(null);
    s.preserveOriginal("x");
    await vi.advanceTimersByTimeAsync(1000); // retry saves z
    expect(s.isSettled()).toBe(true);
  });

  it("a note protected by the safety net but not edited is settled (M2 review H1)", async () => {
    const f = fakeApi();
    f.db.set("a", { body: "| a | b |", rev: 1 });
    const s = new AutoSaver(f.api, { drafts: memDrafts() });
    s.load(note("a", "| a | b |"));
    s.preserveOriginal("| a | b |");
    await s.flush();
    expect(s.isSettled()).toBe(true);
    expect(f.calls).toEqual([]); // and nothing was written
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
