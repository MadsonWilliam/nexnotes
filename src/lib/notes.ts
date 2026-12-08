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

export type NoteSummary = { id: string; title: string; pinned: boolean; charCount: number; updatedAt: number };
export type Hit = { id: string; title: string; pinned: boolean; updatedAt: number; snippet: string };
export type TrashedNote = { id: string; title: string; charCount: number; deletedAt: number };
export type Version = { id: number; body: string; reason: string; createdAt: number };

/** M2: organization (search, pin, trash, history). */
export type OrganizeApi = {
  search(query: string, limit: number): Promise<Hit[]>;
  titles(): Promise<NoteSummary[]>;
  pin(id: string, pinned: boolean): Promise<void>;
  duplicate(id: string): Promise<Note>;
  trash(id: string): Promise<void>;
  trashList(limit: number, offset: number): Promise<TrashedNote[]>;
  restore(id: string): Promise<void>;
  deleteForever(id: string): Promise<void>;
  versions(id: string): Promise<Version[]>;
  restoreVersion(id: string, versionId: number, rev: number): Promise<Saved>;
};

export const organizeApi: OrganizeApi = {
  search: (query, limit) => invoke<Hit[]>("notes_search", { query, limit }),
  titles: () => invoke<NoteSummary[]>("notes_titles"),
  pin: (id, pinned) => invoke("note_pin", { id, pinned }),
  duplicate: (id) => invoke<Note>("note_duplicate", { id }),
  trash: (id) => invoke("note_trash", { id }),
  trashList: (limit, offset) => invoke<TrashedNote[]>("trash_list", { limit, offset }),
  restore: (id) => invoke("note_restore", { id }),
  deleteForever: (id) => invoke("note_delete_forever", { id }),
  versions: (id) => invoke<Version[]>("note_versions", { id }),
  restoreVersion: (id, versionId, rev) => invoke<Saved>("note_version_restore", { id, versionId, rev }),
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
