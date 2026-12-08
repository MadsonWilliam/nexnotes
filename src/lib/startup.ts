import type { DraftStore } from "./draft";
import { errorMessage, type Note, type NotesApi } from "./notes";

export type Startup = {
  /** Note the editor is bound to (null = new, unsaved draft). */
  note: Note | null;
  /** Text to show. Differs from note.body when an emergency draft was re-applied. */
  text: string;
  /** True when the text came from the emergency draft and still needs saving. */
  recovered: boolean;
  notices: string[];
  /** False when the database could not be opened at all. */
  storageOk: boolean;
};

/** Decides what the editor shows when the app opens. Never throws. */
export async function startup(api: Pick<NotesApi, "bootstrap" | "open">, drafts: DraftStore): Promise<Startup> {
  const notices: string[] = [];
  let note: Note | null = null;
  let storageOk = true;

  try {
    const b = await api.bootstrap();
    note = b.note;
    if (b.quarantined) {
      notices.push(
        `O arquivo de notas estava danificado. Ele foi guardado em "${b.quarantined}" e um arquivo novo foi criado.`,
      );
    }
  } catch (e) {
    storageOk = false;
    notices.push(`Não foi possível abrir as notas: ${errorMessage(e)}. O que você digitar fica guardado neste computador até o problema ser resolvido.`);
  }

  const draft = drafts.read();
  if (!draft || draft.body.trim() === "") {
    return { note, text: note?.body ?? "", recovered: false, notices, storageOk };
  }

  if (draft.noteId && note?.id !== draft.noteId && storageOk) {
    try {
      note = await api.open(draft.noteId);
    } catch {
      note = null; // the draft's note is gone: the text becomes a new note
    }
  } else if (draft.noteId === null || (note && draft.noteId !== note.id)) {
    note = null;
  }

  if (note && draft.body === note.body) {
    drafts.clear(); // it was saved after all
    return { note, text: note.body, recovered: false, notices, storageOk };
  }
  notices.push("Recuperamos um texto que não tinha sido salvo da última vez.");
  return { note, text: draft.body, recovered: true, notices, storageOk };
}
