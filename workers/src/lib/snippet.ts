/**
 * snippet.ts — Build a highlighted search excerpt in the Worker.
 *
 * ocr_search is a contentless FTS5 table, so SQLite's snippet() can't be used.
 * This tokenizes like FTS5's `porter unicode61` (letters/digits, diacritics removed,
 * lowercased, porter-stemmed) and marks tokens that match a query term.
 */
import { stem } from './porter';

const TOKEN_RE = /[\p{L}\p{N}]+/gu;
const WINDOW = 30;

export interface QueryTerm {
  /** Stems that must appear consecutively (a one-word term has one). */
  stems: string[];
  /** Last stem is a prefix (from `word*`), compared unstemmed as FTS5 does. */
  prefix: boolean;
}

function normalize(token: string): string {
  return token.normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase();
}

/** Terms to highlight, from the sanitized FTS query (quoted words/phrases and prefix* tokens). */
export function queryTerms(ftsQuery: string): QueryTerm[] {
  const terms = new Map<string, QueryTerm>();
  const add = (t: QueryTerm) => { if (t.stems.length) terms.set((t.prefix ? '*' : '') + t.stems.join(' '), t); };
  const re = /"([^"]*)"|(\S+)\*|(\S+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(ftsQuery)) !== null) {
    if (m[1] !== undefined) {
      add({ stems: (m[1].match(TOKEN_RE) ?? []).map((t) => stem(normalize(t))), prefix: false });
    } else if (m[2] !== undefined) {
      const words = (m[2].match(TOKEN_RE) ?? []).map(normalize);
      add({ stems: [...words.slice(0, -1).map(stem), ...words.slice(-1)], prefix: true });
    } else if (m[3] && !/^(AND|OR|NOT|NEAR)$/.test(m[3])) {
      add({ stems: (m[3].match(TOKEN_RE) ?? []).map((t) => stem(normalize(t))), prefix: false });
    }
  }
  return [...terms.values()];
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/**
 * Excerpt of about WINDOW tokens around the densest cluster of hits, HTML-escaped,
 * with hits wrapped in <mark>. Returns an unhighlighted opening if nothing matches.
 */
export function buildSnippet(text: string, terms: QueryTerm[]): string {
  const tokens: { start: number; end: number; stem: string; term: number }[] = [];
  for (const m of text.matchAll(TOKEN_RE)) {
    tokens.push({ start: m.index!, end: m.index! + m[0].length, stem: stem(normalize(m[0])), term: -1 });
  }
  if (tokens.length === 0) return '';

  // Mark every token covered by a full match of some term
  for (let i = 0; i < tokens.length; i++) {
    for (let k = 0; k < terms.length; k++) {
      const { stems, prefix } = terms[k];
      if (i + stems.length > tokens.length) continue;
      let ok = true;
      for (let j = 0; j < stems.length && ok; j++) {
        const s = tokens[i + j].stem;
        ok = prefix && j === stems.length - 1 ? s.startsWith(stems[j]) : s === stems[j];
      }
      if (ok) {
        for (let j = 0; j < stems.length; j++) tokens[i + j].term = k;
        break;
      }
    }
  }

  // Pick the window with the most distinct terms, then the most hits, a few tokens before its first hit
  let best = 0;
  let bestScore = -1;
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i].term < 0) continue;
    const start = Math.max(0, Math.min(i - 5, tokens.length - WINDOW));
    const seen = new Set<number>();
    let hits = 0;
    for (let j = start; j < Math.min(tokens.length, start + WINDOW); j++) {
      if (tokens[j].term >= 0) { seen.add(tokens[j].term); hits++; }
    }
    const score = seen.size * 1000 + hits;
    if (score > bestScore) { bestScore = score; best = start; }
  }

  const last = Math.min(tokens.length, best + WINDOW) - 1;
  let out = best > 0 ? '...' : '';
  let pos = tokens[best].start;
  for (let j = best; j <= last; j++) {
    const t = tokens[j];
    out += escapeHtml(text.slice(pos, t.start));
    const word = escapeHtml(text.slice(t.start, t.end));
    out += t.term >= 0 ? `<mark>${word}</mark>` : word;
    pos = t.end;
  }
  if (last < tokens.length - 1) out += '...';
  return out;
}
