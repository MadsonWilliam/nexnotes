import { invoke } from "@tauri-apps/api/core";

export type BackupKind = "auto" | "beforeRestore" | "preMigration";
export type BackupEntry = { name: string; kind: BackupKind; at: number; bytes: number };
export type BackupView = {
  entries: BackupEntry[];
  /** In the extra folder only (another PC's copies, a new PC restoring from OneDrive). */
  extraEntries: BackupEntry[];
  extraDir: string | null;
  error: string | null;
  extraError: string | null;
  folder: string | null;
};
export type Exported = { folder: string; notes: number; trashed: number; skipped: { file: string; reason: string }[] };
export type Imported = { imported: number; skipped: { file: string; reason: string }[] };

/** Backups, restore, export and import (M4). Pickers open from Rust; `null` = cancelled. */
export type DataApi = {
  status(): Promise<BackupView>;
  backupNow(): Promise<BackupView>;
  inspect(name: string): Promise<number>;
  chooseExtra(): Promise<BackupView | null>;
  clearExtra(): Promise<BackupView>;
  restore(name: string): Promise<void>;
  exportAll(): Promise<Exported | null>;
  importNotes(): Promise<Imported | null>;
};

export const dataApi: DataApi = {
  status: () => invoke<BackupView>("backup_status"),
  backupNow: () => invoke<BackupView>("backup_now"),
  inspect: (name) => invoke<number>("backup_inspect", { name }),
  chooseExtra: () => invoke<BackupView | null>("backup_choose_extra"),
  clearExtra: () => invoke<BackupView>("backup_clear_extra"),
  restore: (name) => invoke("backup_restore", { name }),
  exportAll: () => invoke<Exported | null>("export_all"),
  importNotes: () => invoke<Imported | null>("import_notes"),
};

const KIND: Record<BackupKind, string> = {
  auto: "diário",
  beforeRestore: "antes de restaurar",
  preMigration: "antes de atualizar",
};

export function backupLabel(e: BackupEntry, now = Date.now()): string {
  const d = new Date(e.at);
  const day = d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" });
  const time = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  const ago = Math.floor((now - e.at) / 86_400_000);
  const when = ago <= 0 ? "hoje" : ago === 1 ? "ontem" : `há ${ago} dias`;
  return `${day} ${time} (${when}) · ${KIND[e.kind]}`;
}

export function sizeLabel(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1048576).toFixed(1).replace(".", ",")} MB`;
}
