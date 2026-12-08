/** Back/forward between opened notes (Ctrl+[ and Ctrl+]), like a browser. */
export type NavState = { stack: string[]; index: number };

export const emptyNav: NavState = { stack: [], index: -1 };
const MAX = 100;

/** Opening a note: drops the "forward" part, avoids repeating the current note. */
export function visit(s: NavState, id: string): NavState {
  if (s.stack[s.index] === id) return s;
  const stack = [...s.stack.slice(0, s.index + 1), id].slice(-MAX);
  return { stack, index: stack.length - 1 };
}

export function back(s: NavState): { state: NavState; id: string } | null {
  return s.index > 0 ? { state: { ...s, index: s.index - 1 }, id: s.stack[s.index - 1] } : null;
}

export function forward(s: NavState): { state: NavState; id: string } | null {
  return s.index < s.stack.length - 1 ? { state: { ...s, index: s.index + 1 }, id: s.stack[s.index + 1] } : null;
}

/** A note left the list (Trash or erased): remove it everywhere. */
export function forget(s: NavState, id: string): NavState {
  const before = s.stack.slice(0, s.index + 1).filter((x) => x !== id).length;
  const stack = s.stack.filter((x) => x !== id);
  return { stack, index: Math.min(stack.length - 1, Math.max(before - 1, stack.length ? 0 : -1)) };
}
