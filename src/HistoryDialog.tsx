import { useEffect, useState } from "react";
import { Dialog } from "./ui/overlays";
import { Button } from "./ui/controls";
import { errorMessage, type OrganizeApi, type Version } from "./lib/notes";

const REASONS: Record<string, string> = {
  auto: "Automática",
  "pre-editor": "Antes do editor novo",
  "antes-de-restaurar": "Antes de restaurar",
};

const when = (ms: number) => new Date(ms).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });

/** Earlier versions of the open note, with a preview and "Restaurar". */
export function HistoryDialog({
  open,
  onOpenChange,
  api,
  noteId,
  onRestore,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  api: OrganizeApi;
  noteId: string | null;
  /** The screen saves the current text first, then restores (current text becomes a version). */
  onRestore: (versionId: number) => Promise<void>;
}) {
  const [versions, setVersions] = useState<Version[] | null>(null);
  const [selected, setSelected] = useState<Version | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open || !noteId) return;
    let alive = true;
    api
      .versions(noteId)
      .then((v) => {
        if (!alive) return;
        setVersions(v);
        setSelected(v[0] ?? null);
      })
      .catch((e) => alive && setError(errorMessage(e)));
    return () => {
      alive = false;
    };
  }, [api, noteId, open]);

  const restore = async () => {
    if (!selected) return;
    setBusy(true);
    try {
      await onRestore(selected.id);
      onOpenChange(false);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Histórico" description="Versões anteriores desta nota. Restaurar guarda o texto atual antes.">
      {error && (
        <p className="nn-hint nn-hint-warn" role="alert">
          {error}
        </p>
      )}
      {!noteId ? (
        <p className="nn-hint">Esta nota ainda não foi salva.</p>
      ) : versions === null ? (
        <p className="nn-hint">Carregando…</p>
      ) : versions.length === 0 ? (
        <p className="nn-hint">Ainda não há versões anteriores. Elas aparecem conforme você edita (no máximo uma a cada 10 minutos).</p>
      ) : (
        <div className="nn-history">
          <ul className="nn-rows" role="listbox" aria-label="Versões">
            {versions.map((v) => (
              <li
                key={v.id}
                role="option"
                aria-selected={selected?.id === v.id}
                tabIndex={0}
                className={`nn-row nn-row-pick ${selected?.id === v.id ? "is-active" : ""}`}
                onClick={() => setSelected(v)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setSelected(v);
                  }
                }}
              >
                <span className="nn-row-main">
                  <span className="nn-row-title">{when(v.createdAt)}</span>
                  <span className="nn-row-sub">
                    {REASONS[v.reason] ?? v.reason} · {Array.from(v.body).length} caracteres
                  </span>
                </span>
              </li>
            ))}
          </ul>
          {selected && (
            <>
              <pre className="nn-history-preview" aria-label="Prévia da versão">
                {selected.body}
              </pre>
              <div className="nn-row nn-row-end">
                <Button variant="primary" disabled={busy} onClick={() => void restore()}>
                  {busy ? "Restaurando…" : "Restaurar esta versão"}
                </Button>
              </div>
            </>
          )}
        </div>
      )}
    </Dialog>
  );
}
