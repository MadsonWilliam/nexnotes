import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { appearanceApi, applyTokens, readHint, systemPrefersDark, writeHint, type AppearanceApi } from "./appearance";
import { buildTokens, resolveDark, sanitizeAppearance, type Appearance } from "./theme";

export type UseAppearance = {
  appearance: Appearance;
  dark: boolean;
  /** Changes are saved as soon as they are picked (no "Salvar" button). */
  update(patch: Partial<Appearance>): void;
  notices: string[];
  /** Set when the database could not store the choice. */
  saveError: string | null;
};

export function useAppearance(api: AppearanceApi = appearanceApi): UseAppearance {
  const [appearance, setAppearance] = useState<Appearance>(() => readHint());
  const [sysDark, setSysDark] = useState(systemPrefersDark);
  const [saveError, setSaveError] = useState<string | null>(null);
  const current = useRef(appearance);

  // Source of truth: the database.
  useEffect(() => {
    let alive = true;
    api
      .load()
      .then((a) => {
        if (alive) {
          current.current = a;
          setAppearance(a);
          writeHint(a);
        }
      })
      .catch(() => {
        /* keep the hint; saving will report the problem */
      });
    return () => {
      alive = false;
    };
  }, [api]);

  // "Sistema" follows Windows live.
  useEffect(() => {
    let mq: MediaQueryList;
    try {
      mq = window.matchMedia("(prefers-color-scheme: dark)");
    } catch {
      return;
    }
    const on = (e: MediaQueryListEvent) => setSysDark(e.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);

  const dark = resolveDark(appearance.mode, sysDark);
  const tokens = useMemo(() => buildTokens(appearance, dark), [appearance, dark]);

  useEffect(() => {
    applyTokens(tokens, appearance.effect);
  }, [tokens, appearance.effect]);

  useEffect(() => {
    void api.setEffect(appearance.effect, dark).catch(() => {
      /* older Windows: the window simply stays without the effect */
    });
  }, [api, appearance.effect, dark]);

  const update = useCallback(
    (patch: Partial<Appearance>) => {
      const next = sanitizeAppearance({ ...current.current, ...patch });
      current.current = next;
      setAppearance(next);
      writeHint(next);
      api
        .save(next)
        .then(() => setSaveError(null))
        .catch((e: unknown) =>
          setSaveError(typeof e === "object" && e && "message" in e ? String((e as { message: unknown }).message) : String(e)),
        );
    },
    [api],
  );

  return { appearance, dark, update, notices: tokens.notices, saveError };
}
