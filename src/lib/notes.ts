import { invoke } from "@tauri-apps/api/core";

export type Note = {
  id: string;
  title: string;
  body: string;
  pinned: boolean;
  rev: number;
  createdAt: number;
  updatedAt: number;
};

export type Saved = { rev: number; title: string; updatedAt: number };

export type Bootstrap = {
  note: Note | null;
  quarantined: string | null;
  preMigrationBackup: string | null;
  dataFile: string;
};

/** Error shape returned by Rust commands (`CmdError`). */
export type CmdError = { code: string; message: string };

export function errorCode(e: unknown): string {
  return typeof e === "object" && e !== null && "code" in e ? String((e as CmdError).code) : "unknown";
}

export function errorMessage(e: unknown): string {
  if (typeof e === "object" && e !== null && "message" in e) return String((e as CmdError).message);
  return String(e);
}

export type NotesApi = {
  bootstrap(): Promise<Bootstrap>;
  open(id: string): Promise<Note>;
  create(body: string): Promise<Note>;
  save(id: string, body: string, rev: number): Promise<Saved>;
  /** Keeps `body` as an earlier version of the note (idempotent). */
  snapshot(id: string, body: string): Promise<boolean>;
};

export const notesApi: NotesApi = {
  bootstrap: () => invoke<Bootstrap>("notes_bootstrap"),
  open: (id) => invoke<Note>("note_open", { id }),
  create: (body) => invoke<Note>("note_create", { body }),
  save: (id, body, rev) => invoke<Saved>("note_save", { id, body, rev }),
  snapshot: (id, body) => invoke<boolean>("note_snapshot", { id, body }),
};

export function flushDone(): Promise<void> {
  return invoke("flush_done");
}
