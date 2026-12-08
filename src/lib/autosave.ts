import type { DraftStore } from "./draft";
import { errorCode, errorMessage, type Note, type NotesApi } from "./notes";
import { isBlank } from "./title";

export type SaveStatus =
  | { kind: "idle" }
  | { kind: "saving" }
  | { kind: "saved"; at: number }
  | { kind: "error"; message: string; retrying: boolean };

export type AutoSaverOptions = {
  delayMs?: number;
  drafts: DraftStore;
  onStatus?: (s: SaveStatus) => void;
  /** A new note row was created (first save of a draft, or after a divert). */
  onNoteCreated?: (n: Note) => void;
  /** The stored note changed under us or vanished: our text went to a NEW note. */
  onDiverted?: (reason: string) => void;
  now?: () => number;
};

const RETRY_STEPS_MS = [1000, 2000, 5000, 10000, 30000];
/** Retrying the same note can never work: divert the text to a new note. */
const DIVERT_CODES = new Set(["conflict", "not_found", "in_trash"]);
/** Retrying can never work at all: stop, keep the draft, tell the user. */
const PERMANENT_CODES = new Set(["too_large", "empty"]);
const NO_DRAFT_WARNING = " Não foi possível guardar a cópia de emergência: não feche o app até salvar.";

/**
 * Saves the text of the open note: 300 ms after typing stops, and whenever
 * `flush()` is called (blur, hide, quit). Saves run one at a time, in order.
 *
 * Safety net: the text is written to the emergency draft BEFORE each save is
 * sent, and the draft is cleared only once nothing newer is waiting. So a save
 * cut short (app closed, process killed, slow disk) never loses the text.
 */
export class AutoSaver {
  private id: string | null = null;
  /** Note the text belongs to while it could not be reopened yet (storage down). */
  private detachedId: string | null = null;
  private rev = 0;
  private lastSaved = "";
  private pending: string | null = null;
  private inflight: string | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private retryIndex = 0;
  private failing = false;
  private draftOk = true;
  /** Texts to keep as versions before this note is first overwritten (M1), in order. */
  private keepOriginal: string[] = [];
  private chain: Promise<void> = Promise.resolve();
  private readonly delayMs: number;
  private readonly now: () => number;

  constructor(
    private readonly api: Pick<NotesApi, "create" | "save" | "open" | "snapshot">,
    private readonly opts: AutoSaverOptions,
  ) {
    this.delayMs = opts.delayMs ?? 300;
    this.now = opts.now ?? Date.now;
  }

  get noteId(): string | null {
    return this.id;
  }

  /** Stored revision of the open note (for "restore version" requests). */
  get currentRev(): number {
    return this.rev;
  }

  /**
   * Everything typed is in the database: nothing pending, nothing in flight, no
   * failing save, no original waiting to be kept. Switching notes requires this,
   * because the emergency draft holds only ONE text (M2).
   */
  isSettled(): boolean {
    // An original waiting to be kept does NOT count: it only matters before an
    // overwrite, and with nothing pending nothing will overwrite it (M2 review H1:
    // every note protected by the M1 safety net blocked switching).
    return !this.failing && this.inflight === null && (this.pending === null || this.pending === this.lastSaved);
  }

  /**
   * Starts tracking a note (or a new, unsaved draft when null).
   * `detachedId`: the note this text belongs to when it could not be opened now.
   */
  load(note: Note | null, detachedId: string | null = null): void {
    clearTimeout(this.timer);
    clearTimeout(this.retryTimer);
    this.id = note?.id ?? null;
    this.detachedId = note ? null : detachedId;
    this.rev = note?.rev ?? 0;
    this.lastSaved = note?.body ?? "";
    this.pending = null;
    this.inflight = null;
    this.failing = false;
    this.retryIndex = 0;
    this.keepOriginal = [];
    this.emit({ kind: "idle" });
  }

  /**
   * The editor would change this note's stored text (Markdown it cannot keep
   * byte for byte): copy the stored text to the note's versions before the
   * first save overwrites it. Nothing is written until the user edits.
   */
  preserveOriginal(storedBody: string): void {
    if (this.id === null && this.detachedId === null) return;
    // A queue: the stored body AND a recovered draft may both need keeping (review L1).
    if (!this.keepOriginal.includes(storedBody)) this.keepOriginal.push(storedBody);
  }

  change(text: string): void {
    this.pending = text;
    if (this.failing) this.writeDraft(text); // saves are failing: keep the newest text safe now
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), this.delayMs);
  }

  /** Saves what is pending now. Resolves when every queued save is done (ok or failed). */
  flush(): Promise<void> {
    clearTimeout(this.timer);
    this.chain = this.chain.then(() => this.saveOnce());
    return this.chain;
  }

  /**
   * Synchronously copies the newest not-yet-saved text to the emergency draft.
   * Call before anything that may end the process (quit). Returns false if
   * there was something to protect and the copy failed.
   */
  protect(): boolean {
    const text = this.pending ?? this.inflight;
    if (text === null || text === this.lastSaved) return true;
    return this.writeDraft(text);
  }

  hasUnsaved(): boolean {
    return (this.pending !== null && this.pending !== this.lastSaved) || this.inflight !== null;
  }

  dispose(): void {
    clearTimeout(this.timer);
    clearTimeout(this.retryTimer);
  }

  private async saveOnce(): Promise<void> {
    const text = this.pending;
    if (text === null) return;
    if (text === this.lastSaved || (this.id === null && this.detachedId === null && isBlank(text))) {
      // Nothing to write (an empty draft never becomes a note).
      this.pending = null;
      this.lastSaved = text;
      this.recovered();
      return;
    }

    this.pending = null;
    this.inflight = text;
    this.writeDraft(text); // before sending: a save cut short must not lose the text
    this.emit({ kind: "saving" });
    try {
      await this.reattach();
      if (this.id === null && isBlank(text)) {
        // Its note is gone and nothing is left to keep: no empty note is created.
        this.inflight = null;
        this.lastSaved = text;
        this.recovered();
        this.opts.drafts.clear();
        this.emit({ kind: "idle" });
        return;
      }
      if (this.id === null) {
        const n = await this.api.create(text);
        this.id = n.id;
        this.rev = n.rev;
        this.opts.onNoteCreated?.(n);
      } else {
        // Each must succeed before the overwrite; a failure goes to the retry path.
        while (this.keepOriginal.length > 0) {
          await this.api.snapshot(this.id, this.keepOriginal[0]);
          this.keepOriginal.shift();
        }
        const s = await this.api.save(this.id, text, this.rev);
        this.rev = s.rev;
      }
      this.lastSaved = text;
      this.inflight = null;
      this.failing = false;
      this.retryIndex = 0;
      clearTimeout(this.retryTimer);
      if (this.pending === null || this.pending === text) {
        this.opts.drafts.clear();
        this.draftOk = true;
        this.emit({ kind: "saved", at: this.now() });
      } else {
        this.writeDraft(this.pending); // newer typing is still only in memory
      }
    } catch (e) {
      this.inflight = null;
      if (this.pending === null) this.pending = text; // newer typing (if any) wins
      const code = errorCode(e);
      if (DIVERT_CODES.has(code)) {
        // Never overwrite what is stored: our text becomes a new note.
        this.id = null;
        this.detachedId = null;
        this.keepOriginal = []; // the stored note is not touched, nothing to keep
        this.rev = 0;
        this.lastSaved = "";
        this.opts.onDiverted?.(errorMessage(e));
        this.retryIndex = 0;
      }
      this.writeDraft(this.pending); // after a divert it points to no note
      this.failing = true;
      const retrying = !PERMANENT_CODES.has(code);
      this.emit({
        kind: "error",
        message: errorMessage(e) + (this.draftOk ? "" : NO_DRAFT_WARNING),
        retrying,
      });
      if (retrying) this.scheduleRetry();
    }
  }

  /** The text belongs to a note we could not open at startup: open it now. */
  private async reattach(): Promise<void> {
    if (this.id !== null || this.detachedId === null) return;
    try {
      const n = await this.api.open(this.detachedId);
      this.id = n.id;
      this.rev = n.rev;
      this.detachedId = null;
    } catch (e) {
      if (DIVERT_CODES.has(errorCode(e))) {
        this.detachedId = null; // gone for good: the text becomes a new note
        this.opts.onDiverted?.(errorMessage(e));
        return;
      }
      throw e; // storage still down: keep the link, retry later
    }
  }

  /** Clears a stale error once there is nothing left to save. */
  private recovered(): void {
    if (!this.failing) return;
    this.failing = false;
    this.retryIndex = 0;
    clearTimeout(this.retryTimer);
    this.opts.drafts.clear();
    this.emit({ kind: "idle" });
  }

  private scheduleRetry(): void {
    clearTimeout(this.retryTimer);
    const delay = RETRY_STEPS_MS[Math.min(this.retryIndex, RETRY_STEPS_MS.length - 1)];
    this.retryIndex++;
    this.retryTimer = setTimeout(() => void this.flush(), delay);
  }

  private writeDraft(body: string): boolean {
    this.draftOk = this.opts.drafts.write({ noteId: this.id ?? this.detachedId, body, at: this.now() });
    return this.draftOk;
  }

  private emit(s: SaveStatus): void {
    this.opts.onStatus?.(s);
  }
}
