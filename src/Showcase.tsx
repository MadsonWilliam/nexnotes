import { useState } from "react";
import { Button, Field, IconButton, Kbd, Segmented, Slider } from "./ui/controls";
import { Dialog, Menu, Select, Toast } from "./ui/overlays";
import { contrast } from "./theme/contrast";
import { DIRECTIONS } from "./theme/palettes";
import { contrastPairs } from "./theme/theme";
import type { UseAppearance } from "./theme/useAppearance";

/** Showcase (vitrine): every base component in the current theme, plus the contrast table. */
export function Showcase({ open, onOpenChange, look }: { open: boolean; onOpenChange: (o: boolean) => void; look: UseAppearance }) {
  const [seg, setSeg] = useState<"a" | "b" | "c">("a");
  const [sel, setSel] = useState<"um" | "dois">("um");
  const [val, setVal] = useState(70);
  const [toast, setToast] = useState<string | null>(null);
  const pairs = contrastPairs(DIRECTIONS[look.appearance.direction][look.dark ? "dark" : "light"]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Componentes" description="Vitrine do design system no tema atual.">
      <section className="nn-showcase">
        <h3>Botões</h3>
        <div className="nn-row">
          <Button variant="primary">Principal</Button>
          <Button>Secundário</Button>
          <Button variant="danger">Excluir</Button>
          <IconButton icon="copy" label="Copiar" />
          <Menu
            label="Mais ações"
            items={[
              { label: "Duplicar", icon: "copy", shortcut: "Ctrl+D", onSelect: () => setToast("Duplicar (exemplo)") },
              { label: "Mandar para a Lixeira", danger: true, onSelect: () => setToast("Lixeira (exemplo)") },
            ]}
          />
        </div>

        <h3>Campos</h3>
        <Field label="Campo de texto" placeholder="Digite algo" hint="Texto de ajuda em linguagem humana." />
        <Select
          label="Select"
          value={sel}
          onChange={setSel}
          options={[
            { value: "um", label: "Primeira opção" },
            { value: "dois", label: "Segunda opção", hint: "Ctrl+2" },
          ]}
        />
        <Segmented
          label="Escolha curta"
          value={seg}
          onChange={setSeg}
          options={[
            { value: "a", label: "Uma" },
            { value: "b", label: "Duas" },
            { value: "c", label: "Três" },
          ]}
        />
        <Slider label="Controle deslizante" value={val} min={0} max={100} unit="%" onChange={setVal} />

        <h3>Texto</h3>
        <p className="nn-sample">
          Texto normal, <span className="nn-muted">secundário</span>, <a href="#" onClick={(e) => e.preventDefault()}>link</a>,{" "}
          <code>código</code>, <mark>marca-texto</mark> e atalho <Kbd>Alt</Kbd> + <Kbd>/</Kbd>.
        </p>
        <Button onClick={() => setToast("Aviso de exemplo: tudo certo.")}>Mostrar aviso</Button>

        <h3>Contraste (WCAG AA)</h3>
        <table className="nn-table">
          <thead>
            <tr>
              <th scope="col">Par</th>
              <th scope="col">Razão</th>
              <th scope="col">Mínimo</th>
            </tr>
          </thead>
          <tbody>
            {pairs.map((p) => {
              const r = contrast(p.fg, p.bg);
              return (
                <tr key={p.name}>
                  <td>{p.name}</td>
                  <td className="nn-num">{r.toFixed(2)}</td>
                  <td className={r >= p.min ? "nn-ok" : "nn-bad"}>
                    {r >= p.min ? "passa" : "falha"} ({p.min})
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
      <Toast message={toast} onDone={() => setToast(null)} />
    </Dialog>
  );
}
