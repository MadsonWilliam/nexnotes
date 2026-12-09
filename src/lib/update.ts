import { invoke } from "@tauri-apps/api/core";

/** A newer version announced by the GitHub release (M5). */
export type Available = { version: string; current: string; notes: string | null };

export type UpdateApi = {
  /** "Procurar atualização": null = already up to date. */
  check(): Promise<Available | null>;
  /** What the automatic check found while the screen was loading. */
  pending(): Promise<Available | null>;
  /** Downloads, checks the signature and installs; the app restarts. */
  install(): Promise<void>;
};

export const updateApi: UpdateApi = {
  check: () => invoke<Available | null>("update_check"),
  pending: () => invoke<Available | null>("update_pending"),
  install: () => invoke("update_install"),
};

export const UPDATE_EVENT = "nexnotes://update";
