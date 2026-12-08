/**
 * Emergency draft: the last text that could NOT be saved to the database
 * (disk full, database unavailable...). Lives in the WebView's localStorage,
 * which is on disk, and is re-applied the next time the app opens.
 */
export type Draft = { noteId: string | null; body: string; at: number };

export type DraftStore = {
  read(): Draft | null;
  write(d: Draft): void;
  clear(): void;
};

const KEY = "nexnotes.emergencyDraft.v1";

export function localDraftStore(storage: Pick<Storage, "getItem" | "setItem" | "removeItem"> | undefined = safeLocalStorage()): DraftStore {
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
      try {
        storage?.setItem(KEY, JSON.stringify(d));
      } catch {
        /* storage full or blocked: nothing more we can do here */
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
