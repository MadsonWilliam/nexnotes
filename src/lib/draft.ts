/**
 * Emergency draft: a second, independent copy of text that is not yet safely in
 * the database. Lives in the WebView's localStorage (on disk) and is re-applied
 * the next time the app opens.
 */
export type Draft = { noteId: string | null; body: string; at: number };

export type DraftStore = {
  read(): Draft | null;
  /** False when the copy could not be written (storage full or blocked). */
  write(d: Draft): boolean;
  clear(): void;
};

const KEY = "nexnotes.emergencyDraft.v1";

export function localDraftStore(
  storage: Pick<Storage, "getItem" | "setItem" | "removeItem"> | undefined = safeLocalStorage(),
): DraftStore {
  return {
    read() {
      try {
        const raw = storage?.getItem(KEY);
        if (!raw) return null;
        const d = JSON.parse(raw) as Draft;
        return typeof d?.body === "string" ? d : null;
      } catch {
        return null;
      }
    },
    write(d) {
      if (!storage) return false;
      try {
        storage.setItem(KEY, JSON.stringify(d));
        return true;
      } catch {
        return false; // e.g. quota (~5M characters in WebView2)
      }
    },
    clear() {
      try {
        storage?.removeItem(KEY);
      } catch {
        /* ignore */
      }
    },
  };
}

function safeLocalStorage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}
