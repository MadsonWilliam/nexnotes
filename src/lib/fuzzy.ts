/** Accent- and case-insensitive. */
export function fold(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/**
 * Letters of the query in order inside the title ("pagnt" finds "Pausa do agente").
 * Returns a score (higher is better) or null. Rewards matches at word starts and
 * consecutive letters; a plain substring scores best.
 */
export function fuzzyScore(query: string, title: string): number | null {
  const q = fold(query).replace(/\s+/g, "");
  const t = fold(title);
  if (!q) return 0;
  const sub = t.indexOf(q);
  if (sub >= 0) return 1000 - sub;
  let score = 0;
  let ti = 0;
  let prev = -2;
  for (const ch of q) {
    const found = t.indexOf(ch, ti);
    if (found < 0) return null;
    if (found === prev + 1) score += 5;
    if (found === 0 || /[\s\-_./]/.test(t[found - 1])) score += 8;
    score += 1;
    prev = found;
    ti = found + 1;
  }
  return score - Math.floor(t.length / 20);
}

/** Splits a snippet with the search markers (U+E000 … U+E001) into parts. */
export function snippetParts(snippet: string): { text: string; hit: boolean }[] {
  const parts: { text: string; hit: boolean }[] = [];
  const re = /([^]*)/g;
  let last = 0;
  for (let m = re.exec(snippet); m; m = re.exec(snippet)) {
    if (m.index > last) parts.push({ text: snippet.slice(last, m.index), hit: false });
    parts.push({ text: m[1], hit: true });
    last = m.index + m[0].length;
  }
  if (last < snippet.length) parts.push({ text: snippet.slice(last), hit: false });
  return parts;
}
