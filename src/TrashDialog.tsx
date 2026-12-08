import { useCallback, useEffect, useState } from "react";
import { Dialog } from "./ui/overlays";
import { Button } from "./ui/controls";
import { errorMessage, type OrganizeApi, type TrashedNote } from "./lib/notes";

const PAGE = 50;

const when = (ms: number) => new Date(ms).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
const daysLeft = (deletedAt: number) => Math.max(0, 30 - Math.floor((Date.now() - deletedAt) / 86_400_000));

/**
 * The Trash: restore, or erase for good (asks first). Items leave on their own
 * after 30 days (D-052).
 */
export function TrashDialog({
  open,
  onOpenChange,
  api,
  onRestored,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  api: OrganizeApi;
  onRestored: (id: string) => void;
}) {
  const [items, setItems] = useState<TrashedNote[]>([]);
  const [more, setMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<TrashedNote | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(
    async (offset: number) => {
      try {
        const page = await api.trashList(PAGE, offset);
        setItems((prev) => (offset === 0 ? page : [...prev, ...page]));
        setMore(page.length === PAGE);
        setError(null);
      } catch (e) {
        setError(errorMessage(e));
      } finally {
        setLoading(false);
      }
    },
    [api],
  );

  useEffect(() => {
    if (!open) return;
    let alive = true;
    api
      .trashList(PAGE, 0)
      .then((page) => {
        if (!alive) return;
        setItems(page);
        setMore(page.length === PAGE);
        setError(null);
      })
      .catch((e) => alive && setError(errorMessage(e)))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [api, open]);

  const restore = async (n: TrashedNote) => {
    try {
      await api.restore(n.id);
      setItems((all) => all.filter((x) => x.id !== n.id));
      onRestored(n.id);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const erase = async (n: TrashedNote) => {
    try {
      await api.deleteForever(n.id);
      setItems((all) => all.filter((x) => x.id !== n.id));
      setConfirming(null);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Lixeira" description="Notas ficam aqui por 30 dias e depois saem sozinhas.">
      {error && (
        <p className="nn-hint nn-hint-warn" role="alert">
          {error}
        </p>
      )}
      {loading ? (
        <p className="nn-hint">Carregando…</p>
      ) : items.length === 0 ? (
        <p className="nn-hint">A Lixeira está vazia.</p>
      ) : (
        <ul className="nn-rows" aria-label="Notas na Lixeira">
          {items.map((n) => (
            <li key={n.id} className="nn-row">
              <span className="nn-row-main">
                <span className="nn-row-title">{n.title}</span>
                <span className="nn-row-sub">
                  apagada em {when(n.deletedAt)} · sai em {daysLeft(n.deletedAt)} dias
                </span>
              </span>
              {confirming?.id === n.id ? (
                <span className="nn-row-actions" role="group" aria-label="Confirmar exclusão">
                  <span className="nn-hint nn-hint-warn">Não dá para desfazer.</span>
                  <Button variant="danger" onClick={() => void erase(n)}>
                    Excluir para sempre
                  </Button>
                  {/* Focus on the safe choice: Enter does not erase by accident (review M3). */}
                  <Button onClick={() => setConfirming(null)} autoFocus>
                    Cancelar
                  </Button>
                </span>
              ) : (
                <span className="nn-row-actions">
                  <Button variant="primary" onClick={() => void restore(n)}>
                    Restaurar
                  </Button>
                  <Button variant="danger" onClick={() => setConfirming(n)}>
                    Excluir…
                  </Button>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {more && <Button onClick={() => void load(items.length)}>Mostrar mais</Button>}
    </Dialog>
  );
}
