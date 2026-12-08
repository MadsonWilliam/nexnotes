import type { DraftStore } from "./draft";
import { errorCode, errorMessage, type Note, type NotesApi } from "./notes";

export type SaveStatus =
  | { kind: "idle" }
  | { kind: "saving" }
  | { kind: "saved"; at: number }
  | { kind: "error"; message: string };

export type AutoSaverOptions = {
  delayMs?: number;
  drafts: DraftStore;
  onStatus?: (s: SaveStatus) => void;
  /** A new note row was created (first save of a draft, or after a conflict). */
  onNoteCreated?: (n: Note) => void;
  /** The stored note changed under us or vanished: our text went to a NEW note. */
  onDiverted?: (reason: string) => void;
  now?: () => number;
};

const RETRY_STEPS_MS = [1000, 2000, 5000, 10000, 30000];
/** Errors where retrying the same note can never work: divert the text to a new note. */
const DIVERT_CODES = new Set(["conflict", "not_found", "in_trash"]);

/**
 * Saves the text of the open note: 300 ms after typing stops, and whenever
 * `flush()` is called (blur, hide, quit). Saves run one at a time, in order.
 * If a save fails the newest text goes to the emergency draft and is retried.
 */
export class AutoSaver {
  private id: string | null = null;
  private rev = 0;
  private lastSaved = "";
  private pending: string | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private retryIndex = 0;
  private failing = false;
  private chain: Promise<void> = Promise.resolve();
  private readonly delayMs: number;
  private readonly now: () => number;

  constructor(
    private readonly api: Pick<NotesApi, "create" | "save">,
    private readonly opts: AutoSaverOptions,
  ) {
    this.delayMs = opts.delayMs ?? 300;
    this.now = opts.now ?? Date.now;
  }

  get noteId(): string | null {
    return this.id;
  }

  /** Starts tracking a note (or a new, unsaved draft when null). */
  load(note: Note | null): void {
    clearTimeout(this.timer);
    clearTimeout(this.retryTimer);
    this.id = note?.id ?? null;
    this.rev = note?.rev ?? 0;
    this.lastSaved = note?.body ?? "";
    this.pending = null;
    this.failing = false;
    this.retryIndex = 0;
    this.emit({ kind: "idle" });
  }

  change(text: string): void {
    this.pending = text;
    if (this.failing) this.writeDraft(text); // keep the newest text safe while saves fail
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), this.delayMs);
  }

  /** Saves what is pending now. Resolves when every queued save is done (ok or failed). */
  flush(): Promise<void> {
    clearTimeout(this.timer);
    this.chain = this.chain.then(() => this.saveOnce());
    return this.chain;
  }

  hasUnsaved(): boolean {
    return this.pending !== null && this.pending !== this.lastSaved;
  }

  dispose(): void {
    clearTimeout(this.timer);
    clearTimeout(this.retryTimer);
  }

  private async saveOnce(): Promise<void> {
    const text = this.pending;
    if (text === null) return;
    if (text === this.lastSaved) {
      this.pending = null;
      return;
    }
    if (this.id === null && text.trim() === "") {
      // An empty draft never becomes a note.
      this.pending = null;
      this.lastSaved = text;
      return;
    }

    this.pending = null;
    this.emit({ kind: "saving" });
    try {
      if (this.id === null) {
        const n = await this.api.create(text);
        this.id = n.id;
        this.rev = n.rev;
        this.opts.onNoteCreated?.(n);
      } else {
        const s = await this.api.save(this.id, text, this.rev);
        this.rev = s.rev;
      }
      this.lastSaved = text;
      this.failing = false;
      this.retryIndex = 0;
      clearTimeout(this.retryTimer);
      this.opts.drafts.clear();
      if (this.pending === null) this.emit({ kind: "saved", at: this.now() });
    } catch (e) {
      // Newer typing (if any) wins; otherwise put this text back.
      if (this.pending === null) this.pending = text;
      if (DIVERT_CODES.has(errorCode(e))) {
        // Never overwrite what is stored: our text becomes a new note.
        this.id = null;
        this.rev = 0;
        this.lastSaved = "";
        this.opts.onDiverted?.(errorMessage(e));
        this.retryIndex = 0;
      }
      this.writeDraft(this.pending); // after a divert it points to no note
      this.failing = true;
      this.emit({ kind: "error", message: errorMessage(e) });
      this.scheduleRetry();
    }
  }

  private scheduleRetry(): void {
    clearTimeout(this.retryTimer);
    const delay = RETRY_STEPS_MS[Math.min(this.retryIndex, RETRY_STEPS_MS.length - 1)];
    this.retryIndex++;
    this.retryTimer = setTimeout(() => void this.flush(), delay);
  }

  private writeDraft(body: string): void {
    this.opts.drafts.write({ noteId: this.id, body, at: this.now() });
  }

  private emit(s: SaveStatus): void {
    this.opts.onStatus?.(s);
  }
}
