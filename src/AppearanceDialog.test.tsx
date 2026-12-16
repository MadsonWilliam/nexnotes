import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { AppearanceDialog } from "./AppearanceDialog";
import { DEFAULT_APPEARANCE, type Appearance } from "./theme/theme";
import { useAppearance, type UseAppearance } from "./theme/useAppearance";
import type { AppearanceApi } from "./theme/appearance";

afterEach(() => {
  cleanup();
  document.documentElement.removeAttribute("style");
});

function lookWith(over: Partial<Appearance> = {}) {
  const update = vi.fn<(patch: Partial<Appearance>) => void>();
  const look: UseAppearance = { appearance: { ...DEFAULT_APPEARANCE, ...over }, dark: true, update, notices: [], saveError: null };
  return Object.assign(look, { update });
}

describe("AppearanceDialog", () => {
  it("every choice is applied at once (no Save button)", () => {
    const look = lookWith();
    render(<AppearanceDialog open onOpenChange={() => {}} look={look} />);
    fireEvent.click(screen.getByLabelText("Claro"));
    expect(look.update).toHaveBeenCalledWith({ mode: "light" });
    fireEvent.click(screen.getByLabelText("Ember"));
    expect(look.update).toHaveBeenCalledWith({ direction: "ember" });
    fireEvent.change(screen.getByLabelText("Cor de destaque"), { target: { value: "#000000" } });
    expect(look.update).toHaveBeenCalledWith({ accent: "#000000" });
    expect(screen.queryByRole("button", { name: /salvar/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /componentes/i })).toBeNull(); // D-084
  });

  it("shows the adjustment notice and lets the user go back to the theme color", () => {
    const look = lookWith({ accent: "#000000" });
    look.notices = ["A cor escolhida sumiria no tema escuro: ela foi clareada para continuar visível."];
    render(<AppearanceDialog open onOpenChange={() => {}} look={look} />);
    expect(screen.getByText(/foi clareada/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Usar a cor do tema" }));
    expect(look.update).toHaveBeenCalledWith({ accent: null });
  });

  it("says when the choice could not be stored", () => {
    const look = lookWith();
    look.saveError = "banco indisponível";
    render(<AppearanceDialog open onOpenChange={() => {}} look={look} />);
    expect(screen.getByRole("alert").textContent).toContain("banco indisponível");
  });
});

describe("useAppearance", () => {
  function api(stored: Appearance = DEFAULT_APPEARANCE) {
    return {
      load: vi.fn(async () => stored),
      save: vi.fn(async () => {}),
      setEffect: vi.fn(async () => {}),
    } satisfies AppearanceApi;
  }

  it("loads the stored choice, applies the tokens and the window effect", async () => {
    const a = api({ ...DEFAULT_APPEARANCE, direction: "ember", mode: "light", effect: "mica" });
    const { result } = renderHook(() => useAppearance(a));
    await waitFor(() => expect(result.current.appearance.direction).toBe("ember"));
    expect(result.current.dark).toBe(false);
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(document.documentElement.style.getPropertyValue("--nn-accent")).toBe("#C2410C");
    await waitFor(() => expect(a.setEffect).toHaveBeenLastCalledWith("mica", false));
  });

  it("saves every change immediately, sanitized", async () => {
    const a = api();
    const { result } = renderHook(() => useAppearance(a));
    await waitFor(() => expect(a.load).toHaveBeenCalled());
    act(() => result.current.update({ opacity: 12 }));
    expect(a.save).toHaveBeenLastCalledWith({ ...DEFAULT_APPEARANCE, opacity: 20 });
    act(() => result.current.update({ mode: "dark" }));
    expect(a.save).toHaveBeenLastCalledWith({ ...DEFAULT_APPEARANCE, opacity: 20, mode: "dark" });
  });

  it("a failed save is reported, not swallowed", async () => {
    const a = api();
    a.save.mockRejectedValueOnce({ code: "unavailable", message: "banco travado" });
    const { result } = renderHook(() => useAppearance(a));
    act(() => result.current.update({ mode: "light" }));
    await waitFor(() => expect(result.current.saveError).toBe("banco travado"));
  });
});
