import { useId } from "react";
import { Button, Segmented, Slider } from "./ui/controls";
import { Dialog, Select } from "./ui/overlays";
import { DIRECTIONS, type DirectionId } from "./theme/palettes";
import { FONT_SIZE_MAX, FONT_SIZE_MIN, OPACITY_MIN, type Corners, type Density, type Effect, type Mode, type TextFont, type TextWidth } from "./theme/theme";
import type { UseAppearance } from "./theme/useAppearance";

const MODES: { value: Mode; label: string }[] = [
  { value: "dark", label: "Escuro" },
  { value: "light", label: "Claro" },
  { value: "system", label: "Sistema" },
];

// v1.1.1: names say what each one looks like (the owner expected a clear see-through window).
const EFFECTS: { value: Effect; label: string; hint?: string }[] = [
  { value: "none", label: "Transparente (nítido)" },
  { value: "acrylic", label: "Vidro fosco (Acrylic)", hint: "desfoca o que está atrás" },
  { value: "mica", label: "Cor do papel de parede (Mica)", hint: "Windows 11" },
];

const EFFECT_HINT: Record<Effect, string> = {
  none: "Com a opacidade abaixo de 100 %, dá para ver nítido o que está atrás da janela. Só o fundo fica transparente; o texto continua sólido.",
  acrylic: "Vidro fosco: o que está atrás aparece desfocado, de propósito. A opacidade controla o quanto do vidro aparece. Pode pesar um pouco ao arrastar a janela.",
  mica: "Tinge a janela com as cores do papel de parede (não mostra as janelas de trás). Aparece melhor com a opacidade baixa. Só no Windows 11.",
};

const FONTS: { value: TextFont; label: string }[] = [
  { value: "inter", label: "Inter" },
  { value: "system", label: "Do Windows" },
  { value: "mono", label: "Monoespaçada" },
];
const WIDTHS: { value: TextWidth; label: string }[] = [
  { value: "narrow", label: "Estreita" },
  { value: "medium", label: "Média" },
  { value: "full", label: "Toda a janela" },
];
const DENSITIES: { value: Density; label: string }[] = [
  { value: "compact", label: "Compacta" },
  { value: "normal", label: "Normal" },
  { value: "comfortable", label: "Confortável" },
];
const CORNERS: { value: Corners; label: string }[] = [
  { value: "round", label: "Arredondados" },
  { value: "square", label: "Retos" },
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
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Aparência" description="Tudo é salvo ao escolher.">
      <AppearanceSection look={look} onShowcase={onShowcase} />
    </Dialog>
  );
}

/** Theme, colours and the note's text: the first group of Settings. */
export function AppearanceSection({ look, onShowcase }: { look: UseAppearance; onShowcase: () => void }) {
  const { appearance: a, dark, update, notices, saveError } = look;
  const colorId = useId();
  const dirName = useId();
  const palette = DIRECTIONS[a.direction][dark ? "dark" : "light"];

  return (
    <>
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
      <p className="nn-hint">{EFFECT_HINT[a.effect]}</p>
      <Slider label="Opacidade do fundo" value={a.opacity} min={OPACITY_MIN} max={100} unit="%" onChange={(opacity) => update({ opacity })} />
      <Segmented label="Cantos" value={a.corners} options={CORNERS} onChange={(corners) => update({ corners })} />

      <Select label="Fonte do texto" value={a.font} options={FONTS} onChange={(font) => update({ font })} />
      <Slider label="Tamanho do texto" value={a.fontSize} min={FONT_SIZE_MIN} max={FONT_SIZE_MAX} unit=" px" onChange={(fontSize) => update({ fontSize })} />
      <Segmented label="Largura do texto" value={a.width} options={WIDTHS} onChange={(width) => update({ width })} />
      <Segmented label="Densidade" value={a.density} options={DENSITIES} onChange={(density) => update({ density })} />

      {saveError && (
        <p className="nn-hint nn-hint-warn" role="alert">
          Não foi possível guardar a escolha: {saveError}
        </p>
      )}

      <div className="nn-row nn-row-end">
        <Button onClick={onShowcase}>Ver componentes</Button>
      </div>
    </>
  );
}
