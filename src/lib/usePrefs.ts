import { useCallback, useEffect, useRef, useState } from "react";
import { DEFAULT_KEYMAP, sanitizeKeymap, type Keymap } from "./keymap";
import { errorMessage } from "./notes";
import {
  DEFAULT_EDITOR,
  prefsApi,
  sanitizeEditor,
  type EditorPrefs,
  type Hotkeys,
  type NativePrefs,
  type PrefsApi,
  type SystemPrefs,
  type WindowPrefs,
} from "./prefs";

export type UsePrefs = {
  editor: EditorPrefs;
  keymap: Keymap;
  /** Null outside the app (tests) or until loaded. */
  native: NativePrefs | null;
  /** Last problem saving a choice (pt-BR), cleared on the next success. */
  error: string | null;
  updateEditor(patch: Partial<EditorPrefs>): void;
  updateKeymap(next: Keymap): void;
  /** Resolves to an error message when Windows refused the shortcut (nothing changes then). */
  setHotkeys(h: Hotkeys): Promise<string | null>;
  setWindow(patch: Partial<WindowPrefs>): void;
  setSystem(patch: Partial<SystemPrefs>): void;
  openDataDir(): void;
  /** The welcome screen was closed: it does not open by itself again. */
  finishOnboarding(): void;
};

/** Editor options become attributes on <html>, read by CSS (code lines, wrap). */
export function applyEditorPrefs(e: EditorPrefs, root: HTMLElement = document.documentElement): void {
  root.dataset.codeLines = e.codeLineNumbers ? "on" : "off";
  root.dataset.codeWrap = e.codeWrap ? "on" : "off";
}

export function usePrefs(api: PrefsApi = prefsApi): UsePrefs {
  const [editor, setEditor] = useState<EditorPrefs>(DEFAULT_EDITOR);
  const [keymap, setKeymap] = useState<Keymap>(DEFAULT_KEYMAP);
  const [native, setNative] = useState<NativePrefs | null>(null);
  const [error, setError] = useState<string | null>(null);
  const editorRef = useRef(editor);
  const nativeRef = useRef(native);
  useEffect(() => {
    nativeRef.current = native;
  }, [native]);

  useEffect(() => {
    let alive = true;
    api
      .loadEditor()
      .then((e) => {
        if (!alive) return;
        editorRef.current = e;
        setEditor(e);
      })
      .catch(() => {});
    api
      .loadKeymap()
      .then((k) => alive && setKeymap(k))
      .catch(() => {});
    api
      .native()
      .then((n) => alive && n && setNative(n))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [api]);

  useEffect(() => applyEditorPrefs(editor), [editor]);

  const report = useCallback((p: Promise<unknown>) => {
    p.then(() => setError(null)).catch((e: unknown) => setError(errorMessage(e)));
  }, []);

  const updateEditor = useCallback(
    (patch: Partial<EditorPrefs>) => {
      const next = sanitizeEditor({ ...editorRef.current, ...patch });
      editorRef.current = next;
      setEditor(next);
      report(api.saveEditor(next));
    },
    [api, report],
  );

  const updateKeymap = useCallback(
    (next: Keymap) => {
      const clean = sanitizeKeymap(next);
      setKeymap(clean);
      report(api.saveKeymap(clean));
    },
    [api, report],
  );

  const setHotkeys = useCallback(
    async (h: Hotkeys) => {
      try {
        setNative(await api.setHotkeys(h));
        setError(null);
        return null;
      } catch (e) {
        return errorMessage(e);
      }
    },
    [api],
  );

  const native_ = useCallback(
    (p: Promise<NativePrefs>) => {
      p.then((n) => {
        nativeRef.current = n;
        setNative(n);
        setError(null);
      }).catch((e: unknown) => {
        setError(errorMessage(e));
        // The switch must not keep showing a choice that was not saved (review M3-7):
        // read back what is really in effect.
        api
          .native()
          .then((n) => {
            if (!n) return;
            nativeRef.current = n;
            setNative(n);
          })
          .catch(() => {});
      });
    },
    [api],
  );

  const setWindow = useCallback(
    (patch: Partial<WindowPrefs>) => {
      const cur = nativeRef.current;
      if (!cur) return;
      const next = { ...cur.window, ...patch };
      nativeRef.current = { ...cur, window: next };
      setNative(nativeRef.current); // instant feedback; the answer confirms it
      native_(api.setWindow(next));
    },
    [api, native_],
  );

  const setSystem = useCallback(
    (patch: Partial<SystemPrefs>) => {
      const cur = nativeRef.current;
      if (!cur) return;
      const next = { ...cur.system, ...patch };
      nativeRef.current = { ...cur, system: next };
      setNative(nativeRef.current);
      native_(api.setSystem(next));
    },
    [api, native_],
  );

  const openDataDir = useCallback(() => report(api.openDataDir()), [api, report]);

  const finishOnboarding = useCallback(() => {
    const cur = nativeRef.current;
    if (cur?.firstRun) {
      nativeRef.current = { ...cur, firstRun: false };
      setNative(nativeRef.current);
    }
    native_(api.finishOnboarding());
  }, [api, native_]);

  return { editor, keymap, native, error, updateEditor, updateKeymap, setHotkeys, setWindow, setSystem, openDataDir, finishOnboarding };
}
