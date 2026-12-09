import { useEffect, useMemo, useState } from "react";
import { ListPalette } from "./ui/ListPalette";
import { Icon } from "./ui/Icon";
import { Kbd } from "./ui/controls";
import { fuzzyScore, snippetParts } from "./lib/fuzzy";
import { errorMessage, type Hit, type NoteSummary, type OrganizeApi } from "./lib/notes";

type Row = { id: string; title: string; pinned: boolean; snippet: string; current: boolean };

const ago = (ms: number) => {
  const d = Math.round((Date.now() - ms) / 86_400_000);
  return d <= 0 ? "hoje" : d === 1 ? "ontem" : `${d} dias`;
};

/**
 * Ctrl+P. Empty: pinned, then recent. Typing: full-text hits (with the matched
 * excerpt) and then titles matched loosely ("pagnt" → "Pausa do agente").
 */
export function SearchDialog({
  open,
  onOpenChange,
  api,
  currentId,
  onOpen,
  onTrashed,
  onPinned,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  api: OrganizeApi;
  currentId: string | null;
  onOpen: (id: string) => void;
  onTrashed: (id: string) => void;
  /** Tells the screen, so the open note's pin mark follows (review M1). */
  onPinned?: (id: string, pinned: boolean) => void;
}) {
  const [query, setQuery] = useState("");
  const [titles, setTitles] = useState<NoteSummary[]>([]);
  const [hits, setHits] = useState<Hit[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0); // bump to reload after pin/trash

  useEffect(() => {
    if (!open) return;
    let alive = true;
    api
      .titles()
      .then((t) => {
        if (!alive) return;
        setTitles(t);
        setError(null); // a later success clears an old error (review L9)
      })
      .catch((e) => alive && setError(errorMessage(e)));
    return () => {
      alive = false;
    };
  }, [api, open, version]);

  // Full-text search, 120 ms after typing stops (filters apply by themselves).
  useEffect(() => {
    const q = query.trim();
    if (!q) return;
    let alive = true;
    const t = setTimeout(() => {
      api
        .search(q, 50)
        .then((h) => {
          if (!alive) return;
          setHits(h);
          setError(null);
        })
        .catch((e) => alive && setError(errorMessage(e)));
    }, 120);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [api, query, version]);

  const rows: Row[] = useMemo(() => {
    const q = query.trim();
    if (!q) {
      return titles.slice(0, 200).map((t) => ({ id: t.id, title: t.title, pinned: t.pinned, snippet: ago(t.updatedAt), current: t.id === currentId }));
    }
    const seen = new Set(hits.map((h) => h.id));
    const fromText = hits.map((h) => ({ id: h.id, title: h.title, pinned: h.pinned, snippet: h.snippet, current: h.id === currentId }));
    const wordsOnly = !q.startsWith("#") && !q.includes(" #");
    const loose = wordsOnly
      ? titles
          .filter((t) => !seen.has(t.id))
          .map((t) => ({ t, s: fuzzyScore(q, t.title) }))
          .filter((x) => x.s !== null)
          .sort((a, b) => (b.s ?? 0) - (a.s ?? 0))
          .slice(0, 30)
          .map(({ t }) => ({ id: t.id, title: t.title, pinned: t.pinned, snippet: "", current: t.id === currentId }))
      : [];
    return [...fromText, ...loose];
  }, [query, titles, hits, currentId]);

  const pin = async (r: Row) => {
    try {
      await api.pin(r.id, !r.pinned);
      onPinned?.(r.id, !r.pinned);
      setVersion((v) => v + 1);
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  const trash = async (r: Row) => {
    try {
      if (r.current) onTrashed(r.id); // the screen saves it first, then trashes
      else await api.trash(r.id);
      setVersion((v) => v + 1);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <ListPalette<Row>
      open={open}
      onOpenChange={onOpenChange}
      label="Buscar notas"
      placeholder="Buscar notas…  (#tag filtra)"
      query={query}
      onQuery={(q) => {
        setQuery(q);
        if (!q.trim()) setHits([]);
      }}
      items={rows}
      itemKey={(r) => r.id}
      onPick={(r) => onOpen(r.id)}
      onKeyAction={(e, r) => {
        if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "p") {
          void pin(r);
          return true;
        }
        if ((e.ctrlKey || e.metaKey) && e.key === "Delete") {
          void trash(r);
          return true;
        }
        return false;
      }}
      renderItem={(r) => (
        <>
          <span className="nn-palette-main">
            <span className="nn-palette-title">
              {r.pinned && (
                <>
                  <Icon name="pin" size={12} />
                  <span className="nn-sr-only">Fixada: </span>
                </>
              )}
              {r.title}
              {r.current && <span className="nn-muted"> · aberta</span>}
            </span>
            {r.snippet && (
              <span className="nn-palette-sub">
                {snippetParts(r.snippet).map((p, i) => (p.hit ? <mark key={i}>{p.text}</mark> : <span key={i}>{p.text}</span>))}
              </span>
            )}
          </span>
          {/* Mouse shortcuts only: the keyboard has Ctrl+Shift+P and Ctrl+Delete, and buttons
              inside an option would be read as part of its name (review A1). */}
          <span className="nn-palette-actions" aria-hidden="true">
            <button
              type="button"
              className="nn-icon-btn"
              tabIndex={-1}
              aria-label={r.pinned ? "Desafixar" : "Fixar"}
              title={`${r.pinned ? "Desafixar" : "Fixar"} (Ctrl+Shift+P)`}
              onClick={(e) => {
                e.stopPropagation();
                void pin(r);
              }}
            >
              <Icon name="pin" size={14} />
            </button>
            <button
              type="button"
              className="nn-icon-btn"
              tabIndex={-1}
              aria-label="Mandar para a Lixeira"
              title="Mandar para a Lixeira (Ctrl+Delete)"
              onClick={(e) => {
                e.stopPropagation();
                void trash(r);
              }}
            >
              <Icon name="trash" size={14} />
            </button>
          </span>
        </>
      )}
      empty={error ? `Não foi possível buscar: ${error}` : query.trim() ? "Nenhuma nota encontrada." : "Nenhuma nota ainda."}
      footer={
        <>
          <Kbd>↑↓</Kbd> navegar · <Kbd>Enter</Kbd> abrir · <Kbd>Ctrl+Shift+P</Kbd> fixar · <Kbd>Ctrl+Del</Kbd> Lixeira
        </>
      }
    />
  );
}
