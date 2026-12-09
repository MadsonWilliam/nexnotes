import * as RDialog from "@radix-ui/react-dialog";
import * as RMenu from "@radix-ui/react-dropdown-menu";
import * as RSelect from "@radix-ui/react-select";
import { useEffect, useId, type ReactNode } from "react";
import { Icon, type IconName } from "./Icon";

/** Dialog: focus trapped inside, Esc closes, focus returns to the opener (Radix). */
export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  onEscapeKeyDown,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  title: string;
  description?: string;
  children: ReactNode;
  /** Call `e.preventDefault()` to keep the dialog open (e.g. Esc cancels something inside). */
  onEscapeKeyDown?: (e: KeyboardEvent) => void;
}) {
  return (
    <RDialog.Root open={open} onOpenChange={onOpenChange}>
      <RDialog.Portal>
        <RDialog.Overlay className="nn-overlay" />
        <RDialog.Content className="nn-dialog" onEscapeKeyDown={onEscapeKeyDown}>
          <div className="nn-dialog-head">
            <RDialog.Title className="nn-dialog-title">{title}</RDialog.Title>
            <RDialog.Close className="nn-icon-btn" aria-label="Fechar" title="Fechar">
              <Icon name="close" />
            </RDialog.Close>
          </div>
          {description ? (
            <RDialog.Description className="nn-hint">{description}</RDialog.Description>
          ) : (
            <RDialog.Description className="nn-sr-only">{title}</RDialog.Description>
          )}
          <div className="nn-dialog-body">{children}</div>
        </RDialog.Content>
      </RDialog.Portal>
    </RDialog.Root>
  );
}

export type MenuItem = { label: string; onSelect: () => void; icon?: IconName; shortcut?: string; danger?: boolean };

/** "Mais ações" style menu: keyboard (arrows, Enter, Esc) by Radix. */
export function Menu({ label, icon = "more", items }: { label: string; icon?: IconName; items: MenuItem[] }) {
  return (
    <RMenu.Root>
      <RMenu.Trigger className="nn-icon-btn" aria-label={label} title={label}>
        <Icon name={icon} />
      </RMenu.Trigger>
      <RMenu.Portal>
        <RMenu.Content className="nn-menu" sideOffset={6} align="start">
          {items.map((it) => (
            <RMenu.Item key={it.label} className={`nn-menu-item ${it.danger ? "is-danger" : ""}`} onSelect={it.onSelect}>
              {it.icon && <Icon name={it.icon} />}
              <span className="nn-menu-label">{it.label}</span>
              {it.shortcut && <span className="nn-menu-shortcut">{it.shortcut}</span>}
            </RMenu.Item>
          ))}
        </RMenu.Content>
      </RMenu.Portal>
    </RMenu.Root>
  );
}

/** Select of the design system: never the native <select> (unreadable in Windows dark). */
export function Select<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string; hint?: string }[];
  onChange: (v: T) => void;
}) {
  const labelId = useId();
  return (
    <div className="nn-field">
      <span className="nn-label" id={labelId}>
        {label}
      </span>
      <RSelect.Root value={value} onValueChange={(v) => onChange(v as T)}>
        <RSelect.Trigger className="nn-select" aria-labelledby={labelId}>
          <RSelect.Value />
          <RSelect.Icon className="nn-select-icon">
            <Icon name="chevronDown" size={14} />
          </RSelect.Icon>
        </RSelect.Trigger>
        <RSelect.Portal>
          <RSelect.Content className="nn-menu" position="popper" sideOffset={4}>
            <RSelect.Viewport>
              {options.map((o) => (
                <RSelect.Item key={o.value} value={o.value} className="nn-menu-item">
                  <RSelect.ItemText>{o.label}</RSelect.ItemText>
                  {o.hint && <span className="nn-menu-shortcut">{o.hint}</span>}
                  <RSelect.ItemIndicator className="nn-menu-check">
                    <Icon name="check" size={14} />
                  </RSelect.ItemIndicator>
                </RSelect.Item>
              ))}
            </RSelect.Viewport>
          </RSelect.Content>
        </RSelect.Portal>
      </RSelect.Root>
    </div>
  );
}

/** Short message at the bottom; announced to screen readers; hides itself. */
export function Toast({ message, onDone, ms = 3500 }: { message: string | null; onDone: () => void; ms?: number }) {
  useEffect(() => {
    if (!message) return;
    const t = setTimeout(onDone, ms);
    return () => clearTimeout(t);
  }, [message, ms, onDone]);
  return (
    <div className="nn-toast-region" role="status" aria-live="polite">
      {message && <div className="nn-toast">{message}</div>}
    </div>
  );
}
