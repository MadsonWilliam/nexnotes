import { useId, useState } from "react";
import { Button, Kbd, Switch } from "./ui/controls";
import { Dialog } from "./ui/overlays";
import type { UsePrefs } from "./lib/usePrefs";

/**
 * Welcome (v1.1): shown once on the first start, and any time from the menu.
 * Numbers are measurements on the owner's PC (docs/etapas/V1_1_RELATORIO.md):
 * NexNotes 1.1 with 1 000 notes and one open, Windows 11 Notepad 11.2609 with an
 * empty document. They change from PC to PC, so they are presented as "about".
 */
export const MEASURED = {
  hiddenMb: 120,
  economyMb: 6,
  openMs: 10,
  notepadMb: 145,
} as const;

const STEPS = ["Atalho", "Leveza", "Pronto"] as const;

export function Onboarding({ open, onClose, prefs }: { open: boolean; onClose: () => void; prefs: UsePrefs }) {
  const [step, setStep] = useState(0);
  const n = prefs.native;
  const shortcut = n?.overrideGlobal ?? n?.hotkeys.global ?? "Alt+/";
  const last = step === STEPS.length - 1;

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title="Bem-vindo ao NexNotes"
      description={`Passo ${step + 1} de ${STEPS.length}: ${STEPS[step]}`}
    >
      {step === 0 && <ShortcutStep prefs={prefs} shortcut={shortcut} />}
      {step === 1 && <LightnessStep prefs={prefs} />}
      {step === 2 && <ReadyStep prefs={prefs} shortcut={shortcut} />}

      <div className="nn-row nn-row-end nn-onboarding-nav">
        {step > 0 && <Button onClick={() => setStep((s) => s - 1)}>Voltar</Button>}
        {!last && (
          <Button variant="primary" onClick={() => setStep((s) => s + 1)}>
            Continuar
          </Button>
        )}
        {last && (
          <Button variant="primary" onClick={onClose}>
            Começar a escrever
          </Button>
        )}
      </div>
    </Dialog>
  );
}

function ShortcutStep({ prefs, shortcut }: { prefs: UsePrefs; shortcut: string }) {
  const n = prefs.native;
  const id = useId();
  const [text, setText] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const failed = n?.global?.error;

  const apply = async () => {
    if (!n || !text.trim()) return;
    setBusy(true);
    const e = await prefs.setHotkeys({ ...n.hotkeys, global: text.trim() });
    setBusy(false);
    setMsg(e ? { ok: false, text: e } : { ok: true, text: `Pronto: agora é ${text.trim()}.` });
    if (!e) setText("");
  };

  return (
    <div className="nn-onboarding">
      <p className="nn-onboarding-lead">
        Um bloco de notas que fica à mão: aperte <Kbd>{shortcut}</Kbd> em qualquer programa para abrir, e de novo (ou <Kbd>Esc</Kbd>)
        para esconder. Ele abre na última nota, e a primeira linha é o título.
      </p>
      {failed && (
        <p className="nn-hint nn-hint-warn" role="alert">
          {failed} Escolha outro atalho abaixo.
        </p>
      )}
      <div className="nn-field">
        <label htmlFor={id}>Prefere outro atalho? (opcional)</label>
        <div className="nn-row">
          <input
            id={id}
            className="nn-input"
            value={text}
            placeholder="Ex.: Ctrl+Alt+N ou Win+Shift+;"
            spellCheck={false}
            disabled={!n || !!n.overrideGlobal || busy}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void apply();
              }
            }}
          />
          <Button variant="primary" disabled={!text.trim() || busy} onClick={() => void apply()}>
            Usar
          </Button>
        </div>
        <p className="nn-hint">
          Escreva com o caractere da tecla, como no seu teclado. Dá para trocar quando quiser em Configurações &gt; Atalhos (Ctrl + ,), que
          também tem a captura rápida: um segundo atalho que já abre numa nota nova.
        </p>
        {msg && (
          <p className={`nn-hint ${msg.ok ? "" : "nn-hint-warn"}`} role={msg.ok ? "status" : "alert"}>
            {msg.text}
          </p>
        )}
      </div>
    </div>
  );
}

function LightnessStep({ prefs }: { prefs: UsePrefs }) {
  const n = prefs.native;
  return (
    <div className="nn-onboarding">
      <p className="nn-onboarding-lead">
        Para abrir na hora, o NexNotes fica carregado em segundo plano. Por isso ele usa memória mesmo escondido, mas quase nada de
        processador: nenhum relógio rodando à toa.
      </p>
      <table className="nn-compare">
        <caption className="nn-sr-only">Uso de memória e tempo para abrir</caption>
        <thead>
          <tr>
            <th scope="col" />
            <th scope="col">Memória</th>
            <th scope="col">Para abrir</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row">NexNotes escondido</th>
            <td>~{MEASURED.hiddenMb} MB</td>
            <td>~{MEASURED.openMs} ms</td>
          </tr>
          <tr>
            <th scope="row">NexNotes no modo econômico</th>
            <td>~{MEASURED.economyMb} MB</td>
            <td>um pouco mais (recarrega a tela)</td>
          </tr>
          <tr>
            <th scope="row">Bloco de Notas do Windows 11, aberto e vazio</th>
            <td>~{MEASURED.notepadMb} MB</td>
            <td>abre do zero a cada vez</td>
          </tr>
        </tbody>
      </table>
      <ul className="nn-onboarding-list">
        <li>
          <strong>Parado:</strong> processador perto de 0 %, escondido ou aberto.
        </li>
        <li>
          <strong>Em uso:</strong> digitar, buscar ou fazer o backup do dia usa o processador por instantes e volta ao repouso.
        </li>
        <li>
          <strong>Muitas notas:</strong> a memória cresce pouco (os números acima são com 1 000 notas). Notas muito grandes e o histórico
          ocupam disco, não memória.
        </li>
      </ul>
      <p className="nn-hint">
        Medido num PC com Windows 11; os números variam de máquina para máquina. O Bloco de Notas não ocupa nada quando está fechado; o
        NexNotes troca essa memória por abrir sempre na hora.
      </p>
      {n && (
        <Switch
          label="Modo econômico"
          hint="Depois de 15 minutos escondido, salva a nota e libera quase toda a memória (fica ~6 MB). Dá para mudar o tempo em Configurações > Sistema."
          checked={n.system.economy}
          onChange={(economy) => prefs.setSystem({ economy })}
        />
      )}
    </div>
  );
}

function ReadyStep({ prefs, shortcut }: { prefs: UsePrefs; shortcut: string }) {
  const n = prefs.native;
  return (
    <div className="nn-onboarding">
      <ul className="nn-onboarding-list">
        <li>
          <Kbd>{shortcut}</Kbd> abre e esconde · <Kbd>Ctrl+N</Kbd> nova nota · <Kbd>Ctrl+P</Kbd> buscar · <Kbd>Ctrl+K</Kbd> todos os comandos
        </li>
        <li>
          Escreva <Kbd>/</Kbd> no texto para inserir código com cores, spoiler, tarefa, aviso e mais.
        </li>
        <li>
          As notas ficam só neste PC, com backup automático todo dia. Nada das notas sai da máquina.
        </li>
      </ul>
      {n && (
        <>
          <Switch label="Iniciar com o Windows" checked={n.system.autostart} onChange={(autostart) => prefs.setSystem({ autostart })} />
          <Switch
            label="Procurar atualização uma vez por dia"
            hint="Só pergunta ao GitHub qual é a versão mais nova; instala apenas quando você clicar."
            checked={n.system.updateCheck}
            onChange={(updateCheck) => prefs.setSystem({ updateCheck })}
          />
        </>
      )}
      <p className="nn-hint">Estas boas-vindas ficam no menu ⋯, em "Boas-vindas e dicas".</p>
    </div>
  );
}
