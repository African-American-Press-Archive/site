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

const NON_ASCII = /[^\x00-\x7f]/;

function normalize(token: string): string {
  // Diacritic stripping only matters for non-ASCII tokens (most OCR text is ASCII)
  return NON_ASCII.test(token) ? token.normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase() : token.toLowerCase();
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
  // Porter stemming never changes a word's first letter, so only words starting with the
  // first letter of some term stem can match; skip stemming the rest (most of the page).
  // Verified on 85,945 words from the corpus (scripts/rebuild/check-porter.mjs word list).
  const firstLetters = new Set(terms.flatMap((t) => t.stems.map((s) => s[0])));
  const cache = new Map<string, string>();
  // Parallel arrays instead of one object per token: pages run to ~10,000 tokens
  const starts: number[] = [];
  const ends: number[] = [];
  const stems: string[] = [];
  const re = new RegExp(TOKEN_RE.source, 'gu');
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const word = m[0];
    const c = word.charCodeAt(0);
    // Cheap first-letter check before normalizing (ASCII fast path)
    const first = c < 128 ? word[0].toLowerCase() : normalize(word)[0];
    let st = '';
    if (firstLetters.has(first)) {
      const norm = normalize(word);
      st = cache.get(norm) ?? stem(norm);
      cache.set(norm, st);
    }
    starts.push(m.index);
    ends.push(m.index + word.length);
    stems.push(st);
  }
  const n = starts.length;
  if (n === 0) return '';

  // Mark every token covered by a full match of some term
  const term = new Int16Array(n).fill(-1);
  for (let i = 0; i < n; i++) {
    if (stems[i] === '') continue;
    for (let k = 0; k < terms.length; k++) {
      const { stems: want, prefix } = terms[k];
      if (i + want.length > n) continue;
      let ok = true;
      for (let j = 0; j < want.length && ok; j++) {
        const s = stems[i + j];
        ok = prefix && j === want.length - 1 ? s !== '' && s.startsWith(want[j]) : s === want[j];
      }
      if (ok) {
        for (let j = 0; j < want.length; j++) term[i + j] = k;
        break;
      }
    }
  }

  // Pick the window with the most distinct terms, then the most hits, a few tokens before its first hit
  let best = 0;
  let bestScore = -1;
  for (let i = 0; i < n; i++) {
    if (term[i] < 0) continue;
    const start = Math.max(0, Math.min(i - 5, n - WINDOW));
    const seen = new Set<number>();
    let hits = 0;
    for (let j = start; j < Math.min(n, start + WINDOW); j++) {
      if (term[j] >= 0) { seen.add(term[j]); hits++; }
    }
    const score = seen.size * 1000 + hits;
    if (score > bestScore) { bestScore = score; best = start; }
  }

  const last = Math.min(n, best + WINDOW) - 1;
  let out = best > 0 ? '...' : '';
  let pos = starts[best];
  for (let j = best; j <= last; j++) {
    out += escapeHtml(text.slice(pos, starts[j]));
    const word = escapeHtml(text.slice(starts[j], ends[j]));
    out += term[j] >= 0 ? `<mark>${word}</mark>` : word;
    pos = ends[j];
  }
  if (last < n - 1) out += '...';
  return out;
}
