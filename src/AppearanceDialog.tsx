import { useId } from "react";
import { Button, Segmented, Slider } from "./ui/controls";
import { Dialog, Select } from "./ui/overlays";
import { DIRECTIONS, type DirectionId } from "./theme/palettes";
import { OPACITY_MIN, type Effect, type Mode } from "./theme/theme";
import type { UseAppearance } from "./theme/useAppearance";

const MODES: { value: Mode; label: string }[] = [
  { value: "dark", label: "Escuro" },
  { value: "light", label: "Claro" },
  { value: "system", label: "Sistema" },
];

const EFFECTS: { value: Effect; label: string; hint?: string }[] = [
  { value: "none", label: "Nenhuma" },
  { value: "mica", label: "Mica", hint: "Windows 11" },
  { value: "acrylic", label: "Acrylic", hint: "pode pesar ao arrastar" },
];

export function AppearanceDialog({
  open,
  onOpenChange,
  look,
  onShowcase,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  look: UseAppearance;
  onShowcase: () => void;
}) {
  const { appearance: a, dark, update, notices, saveError } = look;
  const colorId = useId();
  const dirName = useId();
  const palette = DIRECTIONS[a.direction][dark ? "dark" : "light"];

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Aparência" description="Tudo é salvo ao escolher.">
      <Segmented label="Tema" value={a.mode} options={MODES} onChange={(mode) => update({ mode })} />

      <fieldset className="nn-segmented">
        <legend>Cor</legend>
        <div className="nn-swatches">
          {(Object.keys(DIRECTIONS) as DirectionId[]).map((id) => {
            const p = DIRECTIONS[id][dark ? "dark" : "light"];
            return (
              <label key={id} className={`nn-swatch ${a.direction === id ? "is-on" : ""}`}>
                <input
                  type="radio"
                  name={dirName}
                  value={id}
                  checked={a.direction === id}
                  onChange={() => update({ direction: id })}
                />
                <span className="nn-swatch-dot" style={{ background: p.accent, boxShadow: `0 0 0 3px ${p.bg}` }} aria-hidden="true" />
                {DIRECTIONS[id].name}
              </label>
            );
          })}
        </div>
      </fieldset>

      <div className="nn-field">
        <label htmlFor={colorId}>Cor de destaque</label>
        <div className="nn-row">
          <input
            id={colorId}
            className="nn-color"
            type="color"
            value={(a.accent ?? palette.accent).toLowerCase()}
            onChange={(e) => update({ accent: e.target.value })}
          />
          <span className="nn-num">{a.accent ?? palette.accent}</span>
          {a.accent && (
            <Button onClick={() => update({ accent: null })}>Usar a cor do tema</Button>
          )}
        </div>
        {notices.map((n) => (
          <p key={n} className="nn-hint nn-hint-warn" role="status">
            {n}
          </p>
        ))}
      </div>

      <Select label="Transparência" value={a.effect} options={EFFECTS} onChange={(effect) => update({ effect })} />
      <Slider label="Opacidade do fundo" value={a.opacity} min={OPACITY_MIN} max={100} unit="%" onChange={(opacity) => update({ opacity })} />

      {saveError && (
        <p className="nn-hint nn-hint-warn" role="alert">
          Não foi possível guardar a escolha: {saveError}
        </p>
      )}

      <div className="nn-row nn-row-end">
        <Button onClick={onShowcase}>Ver componentes</Button>
      </div>
    </Dialog>
  );
}
