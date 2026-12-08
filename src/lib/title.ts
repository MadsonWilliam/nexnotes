/** Same rules as `derive_title` / `is_ws` in src-tauri/src/db/notes.rs. Keep both in sync. */
export const UNTITLED = "Sem título";
const TITLE_MAX_CHARS = 120;

/**
 * "Blank": JS `\s` (which already includes U+FEFF) plus U+0085 (NEL).
 * Equals Rust's `char::is_whitespace || c == '\u{FEFF}'`.
 */
const WS = "\\s\\u0085";
const TRIM = new RegExp(`^[${WS}]+|[${WS}]+$`, "g");
const TRIM_START = new RegExp(`^[${WS}]+`);
const ONLY_WS = new RegExp(`^[${WS}]*$`);

export function trimWs(s: string): string {
  return s.replace(TRIM, "");
}

export function isBlank(s: string): boolean {
  return ONLY_WS.test(s);
}

export function deriveTitle(body: string): string {
  const first = body
    .split(/\r?\n/)
    .map(trimWs)
    .find((l) => l.length > 0);
  if (!first) return UNTITLED;
  let line = first.replace(/^#+/, "").replace(TRIM_START, "");
  for (const prefix of ["- [ ] ", "- [x] ", "- ", "> "]) {
    if (line.startsWith(prefix)) {
      line = line.slice(prefix.length);
      break;
    }
  }
  line = trimWs(line);
  if (!line) return UNTITLED;
  const chars = Array.from(line);
  return chars.length > TITLE_MAX_CHARS ? chars.slice(0, TITLE_MAX_CHARS).join("") + "…" : line;
}
