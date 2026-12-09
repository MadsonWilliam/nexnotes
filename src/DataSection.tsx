import { useEffect, useState } from "react";
import { Button } from "./ui/controls";
import { errorMessage } from "./lib/notes";
import { backupLabel, sizeLabel, type BackupEntry, type BackupView, type DataApi } from "./lib/data";

/**
 * Settings > Dados (M4): backups, the extra folder, restore, export and import.
 * Nothing here deletes or overwrites a note without asking: restore asks first and
 * keeps the current state as a backup; import only adds notes.
 */
export function DataSection({
  api,
  onRestore,
  onImported,
  onOpenDataDir,
}: {
  api: DataApi;
  /** Saves the open note, restores, reloads the screen. Rejects if it could not. */
  onRestore: (name: string) => Promise<void>;
  onImported: (count: number) => void;
  onOpenDataDir: () => void;
}) {
  const [view, setView] = useState<BackupView | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ entry: BackupEntry; notes: number | null } | null>(null);

  useEffect(() => {
    let alive = true;
    api
      .status()
      .then((v) => alive && setView(v))
      .catch((e: unknown) => alive && setProblem(errorMessage(e)));
    return () => {
      alive = false;
    };
  }, [api]);

  /** Runs one action at a time; shows its result or its error. */
  const act = async (label: string, fn: () => Promise<string | null | void>) => {
    setBusy(label);
    setProblem(null);
    setMessage(null);
    try {
      const m = await fn();
      if (m) setMessage(m);
    } catch (e) {
      setProblem(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const ask = async (entry: BackupEntry) => {
    setConfirm({ entry, notes: null });
    try {
      const notes = await api.inspect(entry.name);
      setConfirm((c) => (c?.entry.name === entry.name ? { entry, notes } : c));
    } catch (e) {
      setConfirm(null);
      setProblem(`Este backup não pode ser usado: ${errorMessage(e)}`);
    }
  };

  const last = view?.entries.find((e) => e.kind === "auto");

  return (
    <>
      <div className="nn-field">
        <span className="nn-label">Backups automáticos</span>
        <p className="nn-hint">
          Uma cópia conferida por dia, guardando as 7 últimas diárias e 4 semanais. Os backups guardam tudo, até a Lixeira: uma nota
          apagada para sempre ainda fica neles por algumas semanas.{" "}
          {last ? `Última: ${backupLabel(last)}.` : view ? "Nenhuma ainda." : ""}
        </p>
        {view?.error && (
          <p className="nn-hint nn-hint-warn" role="alert">
            {view.error}
          </p>
        )}
        <div className="nn-row">
          <Button disabled={!!busy} onClick={() => void act("now", async () => (setView(await api.backupNow()), "Backup feito e conferido."))}>
            Fazer backup agora
          </Button>
        </div>
      </div>

      <div className="nn-field">
        <span className="nn-label">Cópia extra</span>
        <p className="nn-hint">
          {view?.extraDir
            ? `Cada backup também vai para ${view.extraDir}.`
            : "Opcional: uma segunda cópia de cada backup numa pasta sua (OneDrive, outro disco, pendrive), para o caso de o disco do PC falhar."}
        </p>
        {view?.extraError && (
          <p className="nn-hint nn-hint-warn" role="alert">
            {view.extraError}
          </p>
        )}
        <div className="nn-row">
          <Button
            disabled={!!busy}
            onClick={() =>
              void act("extra", async () => {
                const v = await api.chooseExtra();
                if (!v) return null;
                setView(v);
                return "Pasta extra escolhida. Uma cópia já foi para lá.";
              })
            }
          >
            {view?.extraDir ? "Trocar pasta…" : "Escolher pasta…"}
          </Button>
          {view?.extraDir && (
            <Button disabled={!!busy} onClick={() => void act("clear", async () => (setView(await api.clearExtra()), "Cópia extra desligada. As cópias que já estão lá ficam."))}>
              Desligar
            </Button>
          )}
        </div>
      </div>

      <div className="nn-field">
        <span className="nn-label">Restaurar</span>
        {view && view.entries.length + view.extraEntries.length === 0 && <p className="nn-hint">Nenhum backup ainda.</p>}
        {view && view.entries.length + view.extraEntries.length > 0 && (
          <ul className="nn-rows" aria-label="Backups">
            {[...view.entries.map((e) => ({ e, extra: false })), ...view.extraEntries.map((e) => ({ e, extra: true }))].map(({ e, extra }) => (
              <li key={`${extra ? "x" : "l"}:${e.name}`} className="nn-row">
                <span className="nn-row-main">
                  <span className="nn-row-title">{backupLabel(e)}</span>
                  <span className="nn-row-sub">
                    {sizeLabel(e.bytes)}
                    {extra ? " · só na pasta extra" : ""}
                  </span>
                </span>
                {confirm?.entry.name === e.name ? (
                  <span className="nn-row-actions" role="group" aria-label="Confirmar restauração">
                    <span className="nn-hint nn-hint-warn" role="status">
                      {confirm.notes === null
                        ? "Conferindo…"
                        : `Volta para ${confirm.notes} ${confirm.notes === 1 ? "nota" : "notas"}. As notas de agora ficam guardadas num backup antes; as configurações não mudam.`}
                    </span>
                    <Button
                      variant="danger"
                      disabled={confirm.notes === null || !!busy}
                      onClick={() => void act("restore", async () => onRestore(e.name))}
                    >
                      Restaurar
                    </Button>
                    <Button autoFocus onClick={() => setConfirm(null)}>
                      Cancelar
                    </Button>
                  </span>
                ) : (
                  <span className="nn-row-actions">
                    <Button disabled={!!busy} onClick={() => void ask(e)}>
                      Restaurar…
                    </Button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="nn-field">
        <span className="nn-label">Markdown</span>
        <p className="nn-hint">Exportar cria uma pasta nova com um arquivo .md por nota (e a Lixeira à parte). Importar transforma cada arquivo .md ou .txt numa nota nova.</p>
        <div className="nn-row">
          <Button
            disabled={!!busy}
            onClick={() =>
              void act("export", async () => {
                const r = await api.exportAll();
                if (!r) return null;
                const skipped = r.skipped.length ? ` Não gravadas: ${r.skipped.map((s) => `${s.file} (${s.reason})`).join("; ")}.` : "";
                return `${r.notes} ${r.notes === 1 ? "nota exportada" : "notas exportadas"}${r.trashed ? ` (+${r.trashed} da Lixeira)` : ""} em ${r.folder}.${skipped}`;
              })
            }
          >
            Exportar tudo…
          </Button>
          <Button
            disabled={!!busy}
            onClick={() =>
              void act("import", async () => {
                const r = await api.importNotes();
                if (!r) return null;
                if (r.imported) onImported(r.imported);
                const skipped = r.skipped.length
                  ? ` Pulados: ${r.skipped
                      .slice(0, 5)
                      .map((s) => `${s.file} (${s.reason})`)
                      .join("; ")}${r.skipped.length > 5 ? ` e mais ${r.skipped.length - 5}` : ""}.`
                  : "";
                return `${r.imported} ${r.imported === 1 ? "nota importada" : "notas importadas"}.${skipped}`;
              })
            }
          >
            Importar…
          </Button>
          <Button onClick={onOpenDataDir}>Abrir pasta dos dados</Button>
        </div>
      </div>

      {busy && (
        <p className="nn-hint" role="status">
          Trabalhando…
        </p>
      )}
      {message && (
        <p className="nn-hint" role="status">
          {message}
        </p>
      )}
      {problem && (
        <p className="nn-hint nn-hint-warn" role="alert">
          {problem}
        </p>
      )}
    </>
  );
}
