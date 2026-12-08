import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

const invoke = vi.fn().mockResolvedValue(undefined);
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...a: unknown[]) => invoke(...a) }));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({ onFocusChanged: () => Promise.resolve(() => {}) }),
}));

import App from "./App";
import { shouldHideOnKey } from "./lib/window";

afterEach(() => {
  cleanup();
  invoke.mockClear();
});

describe("shouldHideOnKey", () => {
  it("hides on a plain Escape", () => {
    expect(shouldHideOnKey({ key: "Escape", defaultPrevented: false, isComposing: false })).toBe(true);
  });
  it("ignores Escape already handled by a popup or during IME composition", () => {
    expect(shouldHideOnKey({ key: "Escape", defaultPrevented: true, isComposing: false })).toBe(false);
    expect(shouldHideOnKey({ key: "Escape", defaultPrevented: false, isComposing: true })).toBe(false);
  });
  it("ignores other keys", () => {
    expect(shouldHideOnKey({ key: "a", defaultPrevented: false, isComposing: false })).toBe(false);
  });
});

describe("App", () => {
  it("starts empty with a placeholder title", () => {
    render(<App />);
    expect(screen.getByText("Nova nota")).toBeTruthy();
    expect(screen.getByText("0 caracteres")).toBeTruthy();
  });

  it("uses the first line as the title", () => {
    render(<App />);
    fireEvent.change(screen.getByLabelText("Texto da nota"), {
      target: { value: "Primeira linha é título\nola tudo bem ?" },
    });
    expect(screen.getByText("Primeira linha é título")).toBeTruthy();
  });

  it("Esc asks Rust to hide the window", () => {
    render(<App />);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(invoke).toHaveBeenCalledWith("hide_window");
  });

  it("shows why the shortcut is not working", async () => {
    invoke.mockImplementation((cmd: string) =>
      Promise.resolve(cmd === "hotkey_status" ? { shortcut: "Alt+/", error: "O atalho Alt+/ já está sendo usado" } : undefined),
    );
    render(<App />);
    expect((await screen.findByRole("alert")).textContent).toContain("já está sendo usado");
    invoke.mockReset();
    invoke.mockResolvedValue(undefined);
  });

  it("shows no warning when the shortcut is registered", async () => {
    invoke.mockImplementation((cmd: string) =>
      Promise.resolve(cmd === "hotkey_status" ? { shortcut: "Alt+/", error: null } : undefined),
    );
    render(<App />);
    await screen.findByText("Nova nota");
    expect(screen.queryByRole("alert")).toBeNull();
    invoke.mockReset();
    invoke.mockResolvedValue(undefined);
  });

  it("close button hides instead of quitting", () => {
    render(<App />);
    fireEvent.click(screen.getByLabelText("Esconder (Esc)"));
    expect(invoke).toHaveBeenCalledWith("hide_window");
  });
});
