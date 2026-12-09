import { forwardRef, useId, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from "react";
import { Icon, type IconName } from "./Icon";

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "ghost" | "danger" };

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "ghost", className = "", type = "button", ...rest },
  ref,
) {
  return <button ref={ref} type={type} className={`nn-btn nn-btn-${variant} ${className}`} {...rest} />;
});

/** Icon-only button: the label is required (screen readers + tooltip). */
export const IconButton = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { icon: IconName; label: string }>(
  function IconButton({ icon, label, className = "", type = "button", ...rest }, ref) {
    return (
      <button ref={ref} type={type} className={`nn-icon-btn ${className}`} aria-label={label} title={label} {...rest}>
        <Icon name={icon} />
      </button>
    );
  },
);

export function Field({ label, hint, ...input }: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: ReactNode }) {
  const id = useId();
  return (
    <div className="nn-field">
      <label htmlFor={id}>{label}</label>
      <input id={id} className="nn-input" {...input} />
      {hint && <p className="nn-hint">{hint}</p>}
    </div>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="nn-kbd">{children}</kbd>;
}

/** Choice among a few options (radio group): every option visible, arrows move between them. */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  const name = useId();
  return (
    <fieldset className="nn-segmented">
      <legend>{label}</legend>
      <div className="nn-segmented-row">
        {options.map((o) => (
          <label key={o.value} className={o.value === value ? "is-on" : ""}>
            <input type="radio" name={name} value={o.value} checked={o.value === value} onChange={() => onChange(o.value)} />
            {o.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function Slider({
  label,
  value,
  min,
  max,
  step = 1,
  unit = "",
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  onChange: (v: number) => void;
}) {
  const id = useId();
  return (
    <div className="nn-field">
      <label htmlFor={id}>
        {label} <span className="nn-num">{value}{unit}</span>
      </label>
      <input
        id={id}
        className="nn-slider"
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </div>
  );
}

/** On/off choice, saved at once. A checkbox with the switch role (screen readers say "ligado"). */
export function Switch({
  label,
  hint,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  hint?: ReactNode;
  checked: boolean;
  disabled?: boolean;
  onChange: (on: boolean) => void;
}) {
  const id = useId();
  const hintId = useId();
  return (
    <div className="nn-field nn-switch-field">
      <label htmlFor={id} className="nn-switch-row">
        <span>{label}</span>
        <input
          id={id}
          type="checkbox"
          role="switch"
          className="nn-switch"
          checked={checked}
          disabled={disabled}
          aria-describedby={hint ? hintId : undefined}
          onChange={(e) => onChange(e.target.checked)}
        />
      </label>
      {hint && (
        <p id={hintId} className="nn-hint">
          {hint}
        </p>
      )}
    </div>
  );
}
