import { useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { AppearanceSection } from "./AppearanceDialog";
import { Button, Kbd, Switch } from "./ui/controls";
import { Dialog, Select } from "./ui/overlays";
import type { UseAppearance } from "./theme/useAppearance";
import type { UsePrefs } from "./lib/usePrefs";
import { ACTIONS, comboFromEvent, conflict, DEFAULT_KEYMAP, formatCombo, type Action } from "./lib/keymap";
import { ECONOMY_MINUTES } from "./lib/prefs";
import type { DataApi } from "./lib/data";
import { DataSection } from "./DataSection";
import type { Available, UpdateApi } from "./lib/update";
import { errorMessage } from "./lib/notes";

export type SettingsTab = "appearance" | "window" | "shortcuts" | "editor" | "system" | "data";

const TABS: { id: SettingsTab; label: string }[] = [
  { id: "appearance", label: "Aparência" },
  { id: "window", label: "Janela" },
  { id: "shortcuts", label: "Atalhos" },
  { id: "editor", label: "Editor" },
  { id: "system", label: "Sistema" },
  { id: "data", label: "Dados" },
];

/** Settings (M3): every choice is saved at once, no "Salvar" button (BLUEPRINT, section 5). */
export function SettingsDialog({
  open,
  onOpenChange,
  look,
  prefs,
  tab: initialTab = "appearance",
  onShowcase,
  data,
  onRestore,
  onImported,
  updateApi,
  onUpdateFound,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  look: UseAppearance;
  prefs: UsePrefs;
  tab?: SettingsTab;
  onShowcase: () => void;
  data: DataApi;
  onRestore: (name: string) => Promise<void>;
  onImported: (count: number) => void;
  updateApi: UpdateApi;
  onUpdateFound: (u: Available) => void;
}) {
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  /** A shortcut is being recorded: Esc cancels it instead of closing Settings (review M3-5). */
  const recording = useRef(false);
  const base = useId();

  // Arrow keys move between tabs (WAI-ARIA tabs pattern).
  const onTabKey = (e: ReactKeyboardEvent) => {
    const i = TABS.findIndex((t) => t.id === tab);
    const next = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? TABS.length - 1 : null;
    if (next === null) return;
    e.preventDefault();
    const t = TABS[(next + TABS.length) % TABS.length];
    setTab(t.id);
    document.getElementById(`${base}-tab-${t.id}`)?.focus();
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Configurações"
      description="Tudo é salvo ao escolher."
      onEscapeKeyDown={(e) => {
        if (recording.current) e.preventDefault();
      }}
    >
      <div className="nn-tabs" role="tablist" aria-label="Grupos" onKeyDown={onTabKey}>
        {TABS.map((t) => (
          <button
            key={t.id}
            id={`${base}-tab-${t.id}`}
            type="button"
            role="tab"
            className="nn-tab"
            aria-selected={tab === t.id}
            aria-controls={`${base}-panel`}
            tabIndex={tab === t.id ? 0 : -1}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div id={`${base}-panel`} role="tabpanel" aria-labelledby={`${base}-tab-${tab}`} className="nn-tabpanel">
        {tab === "appearance" && <AppearanceSection look={look} onShowcase={onShowcase} />}
        {tab === "window" && <WindowSection prefs={prefs} />}
        {tab === "shortcuts" && <ShortcutsSection prefs={prefs} onRecording={(r) => (recording.current = r)} />}
        {tab === "editor" && <EditorSection prefs={prefs} />}
        {tab === "system" && <SystemSection prefs={prefs} updateApi={updateApi} onUpdateFound={onUpdateFound} />}
        {tab === "data" && <DataSection api={data} onRestore={onRestore} onImported={onImported} onOpenDataDir={prefs.openDataDir} />}
        {prefs.error && (
          <p className="nn-hint nn-hint-warn" role="alert">
            Não foi possível guardar a escolha: {prefs.error}
          </p>
        )}
      </div>
    </Dialog>
  );
}

function Unavailable() {
  return <p className="nn-hint">Carregando…</p>;
}

function WindowSection({ prefs }: { prefs: UsePrefs }) {
  const n = prefs.native;
  if (!n) return <Unavailable />;
  return (
    <>
      <Switch label="Sempre por cima" checked={n.window.alwaysOnTop} onChange={(alwaysOnTop) => prefs.setWindow({ alwaysOnTop })} />
      <Switch
        label="Esconder ao perder o foco"
        hint="Clicar em outro programa esconde a janela. A nota é salva antes, como no Esc."
        checked={n.window.hideOnBlur}
        onChange={(hideOnBlur) => prefs.setWindow({ hideOnBlur })}
      />
      <p className="nn-hint">
        A janela abre no monitor onde está o mouse, no lugar e no tamanho que tinha nele. Transparência, opacidade e cantos ficam em Aparência.
      </p>
    </>
  );
}

function GlobalShortcut({
  label,
  hint,
  value,
  optional,
  disabled,
  failed,
  onApply,
}: {
  label: string;
  hint: string;
  value: string | null;
  optional?: boolean;
  disabled?: boolean;
  /** The saved shortcut failed to register: "Usar" tries it again (review M3-2). */
  failed?: boolean;
  onApply: (v: string | null) => Promise<string | null>;
}) {
  const id = useId();
  const [text, setText] = useState(value ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const apply = async (v: string | null) => {
    setBusy(true);
    const e = await onApply(v);
    setBusy(false);
    setError(e);
  };
  const changed = (text.trim() || null) !== value || (!!failed && !!value);
  return (
    <div className="nn-field">
      <label htmlFor={id}>{label}</label>
      <div className="nn-row">
        <input
          id={id}
          className="nn-input"
          value={text}
          disabled={disabled || busy}
          placeholder={optional ? "Desligado" : "Alt+/"}
          spellCheck={false}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && changed) {
              e.preventDefault();
              void apply(text.trim() || null);
            }
          }}
        />
        <Button variant="primary" disabled={disabled || busy || !changed} onClick={() => void apply(text.trim() || null)}>
          Usar
        </Button>
        {optional && value && (
          <Button disabled={disabled || busy} onClick={() => void apply(null)}>
            Desligar
          </Button>
        )}
      </div>
      <p className="nn-hint">{hint}</p>
      {error && (
        <p className="nn-hint nn-hint-warn" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

function ShortcutsSection({ prefs, onRecording }: { prefs: UsePrefs; onRecording: (r: boolean) => void }) {
  const n = prefs.native;
  const [recording, setRecordingState] = useState<Action | null>(null);
  const setRecording = (a: Action | null) => {
    onRecording(a !== null);
    setRecordingState(a);
  };
  const [problem, setProblem] = useState<string | null>(null);

  const record = (action: Action) => (e: ReactKeyboardEvent) => {
    if (e.key === "Escape" || e.key === "Tab") {
      setRecording(null);
      return; // Esc cancels; the dialog stays open (onEscapeKeyDown above)
    }
    if (["Control", "Shift", "Meta", "Alt", "AltGraph"].includes(e.key)) return; // still choosing
    e.preventDefault();
    e.stopPropagation();
    const combo = comboFromEvent(e.nativeEvent);
    if (!combo) {
      setProblem("Use Ctrl (com ou sem Shift) e uma tecla. Alt fica de fora: no Windows ele se confunde com o AltGr.");
      return;
    }
    const why = conflict(prefs.keymap, action, combo);
    if (why) {
      setProblem(why);
      return;
    }
    setProblem(null);
    setRecording(null);
    prefs.updateKeymap({ ...prefs.keymap, [action]: formatCombo(combo) });
  };

  return (
    <>
      {n ? (
        <>
          <GlobalShortcut
            key={`g:${n.hotkeys.global}`}
            label="Abrir e esconder (de qualquer programa)"
            hint={
              n.overrideGlobal
                ? `Atalho de teste ativo (${n.overrideGlobal}): o atalho salvo vale quando o app abrir sem ele.`
                : "Escreva o atalho com o caractere da tecla, como no seu teclado: Alt+/, Ctrl+Alt+N, Win+Shift+;. Vale na hora."
            }
            value={n.hotkeys.global}
            disabled={!!n.overrideGlobal}
            failed={!!n.global?.error}
            onApply={(v) => prefs.setHotkeys({ ...n.hotkeys, global: v ?? "" })}
          />
          <GlobalShortcut
            key={`c:${n.hotkeys.capture ?? ""}`}
            label="Captura rápida (abre já numa nota nova)"
            hint="Opcional. Ex.: Alt+Shift+/."
            value={n.hotkeys.capture}
            optional
            failed={!!n.capture?.error}
            onApply={(v) => prefs.setHotkeys({ ...n.hotkeys, capture: v })}
          />
          {n.global?.error && (
            <p className="nn-hint nn-hint-warn" role="alert">
              {n.global.error}
            </p>
          )}
          {n.capture?.error && (
            <p className="nn-hint nn-hint-warn" role="alert">
              {n.capture.error}
            </p>
          )}
        </>
      ) : (
        <Unavailable />
      )}

      <fieldset className="nn-segmented">
        <legend>Dentro do NexNotes</legend>
        <ul className="nn-keys" aria-label="Atalhos internos">
          {ACTIONS.map(({ id, label }) => (
            <li key={id} className="nn-keys-row">
              <span>{label}</span>
              {recording === id ? (
                <button type="button" className="nn-btn nn-btn-primary nn-keys-rec" data-recording="" autoFocus onKeyDown={record(id)} onBlur={() => setRecording(null)}>
                  Pressione o atalho…
                </button>
              ) : (
                <button
                  type="button"
                  className="nn-btn nn-btn-ghost nn-keys-btn"
                  aria-label={`${label}: ${prefs.keymap[id] || "sem atalho"}. Trocar`}
                  onClick={() => {
                    setProblem(null);
                    setRecording(id);
                  }}
                >
                  {prefs.keymap[id] ? <Kbd>{prefs.keymap[id]}</Kbd> : <span className="nn-muted">Sem atalho</span>}
                </button>
              )}
            </li>
          ))}
        </ul>
        {problem && (
          <p className="nn-hint nn-hint-warn" role="alert">
            {problem}
          </p>
        )}
        <div className="nn-row nn-row-end">
          <Button onClick={() => prefs.updateKeymap(DEFAULT_KEYMAP)}>Restaurar padrão</Button>
        </div>
      </fieldset>
    </>
  );
}

function EditorSection({ prefs }: { prefs: UsePrefs }) {
  const e = prefs.editor;
  return (
    <>
      <Switch
        label="Verificação ortográfica"
        hint="Usa os idiomas de verificação do Windows."
        checked={e.spellcheck}
        onChange={(spellcheck) => prefs.updateEditor({ spellcheck })}
      />
      <Switch
        label="Números de linha no código"
        hint={e.codeWrap ? "Ficam ocultos enquanto a quebra de linha no código estiver ligada." : undefined}
        checked={e.codeLineNumbers}
        onChange={(codeLineNumbers) => prefs.updateEditor({ codeLineNumbers })}
      />
      <Switch label="Quebra de linha no código" checked={e.codeWrap} onChange={(codeWrap) => prefs.updateEditor({ codeWrap })} />
      <p className="nn-hint">A primeira linha é sempre o título.</p>
    </>
  );
}

const MINUTES = ECONOMY_MINUTES.map((m) => ({ value: String(m), label: m === 60 ? "1 hora" : `${m} minutos` }));

function SystemSection({ prefs, updateApi, onUpdateFound }: { prefs: UsePrefs; updateApi: UpdateApi; onUpdateFound: (u: Available) => void }) {
  const n = prefs.native;
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  if (!n) return <Unavailable />;
  const check = async () => {
    setChecking(true);
    setResult(null);
    try {
      const u = await updateApi.check();
      if (u) {
        onUpdateFound(u);
        setResult({ ok: true, text: `Versão ${u.version} disponível. Use "Atualizar agora" no aviso.` });
      } else setResult({ ok: true, text: "Você já está na versão mais nova." });
    } catch (e) {
      setResult({ ok: false, text: `Não foi possível procurar: ${errorMessage(e)}` });
    } finally {
      setChecking(false);
    }
  };
  return (
    <>
      <Switch label="Iniciar com o Windows" checked={n.system.autostart} onChange={(autostart) => prefs.setSystem({ autostart })} />
      {n.autostartError && (
        <p className="nn-hint nn-hint-warn" role="alert">
          {n.autostartError}
        </p>
      )}
      <Switch
        label="Modo econômico"
        hint="Depois de um tempo escondido, o NexNotes salva a nota e libera quase toda a memória. A próxima abertura demora um pouco mais."
        checked={n.system.economy}
        onChange={(economy) => prefs.setSystem({ economy })}
      />
      {n.system.economy && (
        <Select
          label="Liberar a memória depois de"
          value={String(n.system.economyMinutes)}
          options={MINUTES}
          onChange={(v) => prefs.setSystem({ economyMinutes: Number(v) })}
        />
      )}
      <Switch
        label="Procurar atualização uma vez por dia"
        hint="Pergunta ao GitHub qual é a versão mais nova. Nenhum dado das notas sai do PC; só instala quando você clicar."
        checked={n.system.updateCheck}
        onChange={(updateCheck) => prefs.setSystem({ updateCheck })}
      />
      <div className="nn-row">
        <Button disabled={checking} onClick={() => void check()}>
          {checking ? "Procurando…" : "Procurar atualização"}
        </Button>
      </div>
      {result && (
        <p className={`nn-hint ${result.ok ? "" : "nn-hint-warn"}`} role={result.ok ? "status" : "alert"}>
          {result.text}
        </p>
      )}
      <p className="nn-hint">Backups, exportar e importar ficam em Dados.</p>
    </>
  );
}

