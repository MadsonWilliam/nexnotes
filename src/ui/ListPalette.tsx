import * as RDialog from "@radix-ui/react-dialog";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

/**
 * Search field + list, keyboard first (Raycast-style): arrows move, Enter picks,
 * Esc closes (only the palette: Radix handles it before the window's Esc).
 */
export function ListPalette<T>({
  open,
  onOpenChange,
  label,
  placeholder,
  query,
  onQuery,
  items,
  itemKey,
  renderItem,
  onPick,
  onKeyAction,
  empty,
  footer,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  label: string;
  placeholder: string;
  query: string;
  onQuery: (q: string) => void;
  items: T[];
  itemKey: (t: T) => string;
  renderItem: (t: T, active: boolean) => ReactNode;
  onPick: (t: T) => void;
  /** Extra keys on the highlighted item (e.g. pin, trash). Return true if handled. */
  onKeyAction?: (e: React.KeyboardEvent, t: T) => boolean;
  empty: ReactNode;
  footer?: ReactNode;
}) {
  const [index, setIndex] = useState(0);
  const [lastItems, setLastItems] = useState(items);
  if (items !== lastItems) {
    setLastItems(items);
    setIndex(0);
  }
  const listId = useId();
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${index}"]`)?.scrollIntoView?.({ block: "nearest" });
  }, [index]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setIndex((i) => Math.min(items.length - 1, i + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setIndex((i) => Math.max(0, i - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (items[index]) onPick(items[index]);
    } else if (items[index] && onKeyAction?.(e, items[index])) {
      e.preventDefault();
    }
  };

  return (
    <RDialog.Root open={open} onOpenChange={onOpenChange}>
      <RDialog.Portal>
        <RDialog.Overlay className="nn-overlay" />
        <RDialog.Content className="nn-palette" aria-describedby={undefined}>
          <RDialog.Title className="nn-sr-only">{label}</RDialog.Title>
          <input
            className="nn-palette-input"
            autoFocus
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-activedescendant={items[index] ? `${listId}-${index}` : undefined}
            aria-label={label}
            placeholder={placeholder}
            value={query}
            onChange={(e) => onQuery(e.target.value)}
            onKeyDown={onKeyDown}
          />
          <div className="nn-palette-list" role="listbox" id={listId} aria-label={label} ref={listRef}>
            {items.length === 0 ? (
              <div className="nn-palette-empty">{empty}</div>
            ) : (
              items.map((it, i) => (
                <div
                  key={itemKey(it)}
                  id={`${listId}-${i}`}
                  data-index={i}
                  role="option"
                  aria-selected={i === index}
                  className={`nn-palette-item ${i === index ? "is-active" : ""}`}
                  onMouseMove={() => setIndex(i)}
                  onClick={() => onPick(it)}
                >
                  {renderItem(it, i === index)}
                </div>
              ))
            )}
          </div>
          {footer && <div className="nn-palette-foot">{footer}</div>}
        </RDialog.Content>
      </RDialog.Portal>
    </RDialog.Root>
  );
}
