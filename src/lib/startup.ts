import type { DraftStore } from "./draft";
import { errorCode, errorMessage, type Note, type NotesApi } from "./notes";
import { isBlank } from "./title";

export type Startup = {
  /** Note the editor is bound to (null = new note, or one we could not open yet). */
  note: Note | null;
  /** When `note` is null but the text belongs to a known note that could not be opened now. */
  detachedNoteId: string | null;
  /** Text to show. Differs from note.body when an emergency draft was re-applied. */
  text: string;
  /** True when the text came from the emergency draft and still needs saving. */
  recovered: boolean;
  notices: string[];
  /** False when the database could not be opened at all. */
  storageOk: boolean;
};

/** Only these mean "that note is really gone"; anything else may be temporary. */
const GONE = new Set(["not_found", "in_trash"]);

/** Decides what the editor shows when the app opens. Never throws. */
export async function startup(api: Pick<NotesApi, "bootstrap" | "open">, drafts: DraftStore): Promise<Startup> {
  const notices: string[] = [];
  let note: Note | null = null;
  let detachedNoteId: string | null = null;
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
    notices.push(
      `Não foi possível abrir as notas: ${errorMessage(e)}. O que você digitar fica guardado neste computador e é salvo assim que o arquivo voltar a abrir.`,
    );
  }

  const draft = drafts.read();
  if (!draft || isBlank(draft.body)) {
    return { note, detachedNoteId, text: note?.body ?? "", recovered: false, notices, storageOk };
  }

  if (draft.noteId === null) {
    note = null; // never-saved text: becomes a new note
  } else if (note?.id !== draft.noteId) {
    note = null;
    if (storageOk) {
      try {
        note = await api.open(draft.noteId);
      } catch (e) {
        // Gone for good: new note. Anything else (database busy...): keep the link.
        if (!GONE.has(errorCode(e))) detachedNoteId = draft.noteId;
      }
    } else {
      detachedNoteId = draft.noteId;
    }
  }

  if (note && draft.body === note.body) {
    drafts.clear(); // it was saved after all
    return { note, detachedNoteId: null, text: note.body, recovered: false, notices, storageOk };
  }
  notices.push("Recuperamos um texto que não tinha sido salvo da última vez.");
  return { note, detachedNoteId, text: draft.body, recovered: true, notices, storageOk };
}
