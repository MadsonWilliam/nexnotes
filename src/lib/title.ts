/** Same rules as `derive_title` in src-tauri/src/db/notes.rs. Keep both in sync. */
export const UNTITLED = "Sem título";
const TITLE_MAX_CHARS = 120;

export function deriveTitle(body: string): string {
  const first = body
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l.length > 0);
  if (!first) return UNTITLED;
  let line = first.replace(/^#+/, "").trimStart();
  for (const prefix of ["- [ ] ", "- [x] ", "- ", "> "]) {
    if (line.startsWith(prefix)) {
      line = line.slice(prefix.length);
      break;
    }
  }
  line = line.trim();
  if (!line) return UNTITLED;
  const chars = Array.from(line);
  return chars.length > TITLE_MAX_CHARS ? chars.slice(0, TITLE_MAX_CHARS).join("") + "…" : line;
}
