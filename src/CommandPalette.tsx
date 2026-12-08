import { useMemo, useState } from "react";
import { ListPalette } from "./ui/ListPalette";
import { Icon, type IconName } from "./ui/Icon";
import { Kbd } from "./ui/controls";
import { fold } from "./lib/fuzzy";

export type Command = { id: string; label: string; icon: IconName; shortcut?: string; run: () => void; disabled?: boolean };

/** Ctrl+K: every action, with its shortcut, filterable (no accents needed). */
export function CommandPalette({
  open,
  onOpenChange,
  commands,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  commands: Command[];
}) {
  const [query, setQuery] = useState("");
  const items = useMemo(() => {
    const q = fold(query.trim());
    return commands.filter((c) => !c.disabled && (!q || fold(c.label).includes(q)));
  }, [commands, query]);

  return (
    <ListPalette<Command>
      open={open}
      onOpenChange={onOpenChange}
      label="Comandos"
      placeholder="O que você quer fazer?"
      query={query}
      onQuery={setQuery}
      items={items}
      itemKey={(c) => c.id}
      onPick={(c) => {
        onOpenChange(false);
        c.run();
      }}
      renderItem={(c) => (
        <>
          <Icon name={c.icon} size={15} />
          <span className="nn-palette-main nn-palette-title">{c.label}</span>
          {c.shortcut && <Kbd>{c.shortcut}</Kbd>}
        </>
      )}
      empty="Nenhum comando."
    />
  );
}
