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
  line = trimWs(cleanInline(trimWs(line)));
  if (!line) return UNTITLED;
  const chars = Array.from(line);
  return chars.length > TITLE_MAX_CHARS ? chars.slice(0, TITLE_MAX_CHARS).join("") + "…" : line;
}

const ASCII_PUNCT = /[!-/:-@[-`{-~]/;
const ENTITIES: [string, string][] = [
  ["&#32;", " "],
  ["&#9;", " "],
  ["&lt;", "<"],
  ["&gt;", ">"],
  ["&quot;", '"'],
  ["&amp;", "&"],
];

/** Same algorithm as `clean_inline` in notes.rs: Markdown out of a title, spoilers as "•••". */
export function cleanInline(line: string): string {
  const c = Array.from(line);
  const at = (i: number, s: string) => {
    const p = Array.from(s);
    return i + p.length <= c.length && p.every((ch, k) => c[i + k] === ch);
  };
  let out = "";
  let i = 0;
  while (i < c.length) {
    const ch = c[i];
    if (ch === "\\" && i + 1 < c.length && ASCII_PUNCT.test(c[i + 1])) {
      out += c[i + 1];
      i += 2;
    } else if (at(i, "||")) {
      let j = i + 2;
      let close = -1;
      while (j + 1 < c.length) {
        if (c[j] === "\\") {
          j += 2;
          continue;
        }
        if (c[j] === "|" && c[j + 1] === "|" && j > i + 2) {
          close = j;
          break;
        }
        j++;
      }
      if (close >= 0) {
        out += "•••";
        i = close + 2;
      } else {
        out += "||";
        i += 2;
      }
    } else if (at(i, "**") || at(i, "~~") || at(i, "==")) {
      i += 2;
    } else if (ch === "`") {
      i += 1;
    } else if (ch === "&") {
      const e = ENTITIES.find(([k]) => at(i, k));
      if (e) {
        out += e[1];
        i += Array.from(e[0]).length;
      } else {
        out += ch;
        i++;
      }
    } else {
      out += ch;
      i++;
    }
  }
  return out;
}
