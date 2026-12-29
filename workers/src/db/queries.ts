import type { Paper, Issue, IssueNote, Page, SearchResult, SearchFilters, YearStat } from '../types';
import { MIN_YEAR, MAX_YEAR } from '../types';
import { fetchPageText, paperFacet, yearStartId } from '../lib/ocr-text';
import { queryTerms, buildSnippet } from '../lib/snippet';
import { Timings } from '../lib/timing';

const ITEMS_PER_PAGE = 20;
const ISSUES_PER_PAGE = 12;
// Above this many FTS matches, search skips exact counts and facets and reports "N+".
// Counting matches in the FTS index is cheap; grouping them by paper/year needs a pages join.
export const SEARCH_COUNT_CAP = 50000;

// The papers table (77 rows) changes only when a paper is added, so keep it in isolate
// memory briefly instead of spending a D1 round trip on every request.
const PAPERS_TTL_MS = 5 * 60 * 1000;
let papersCache: { at: number; papers: Promise<Paper[]> } | null = null;

export async function getAllPapers(db: D1Database): Promise<Paper[]> {
  if (!papersCache || Date.now() - papersCache.at > PAPERS_TTL_MS) {
    const papers = db.prepare("SELECT * FROM papers ORDER BY CASE WHEN title LIKE 'The %' THEN SUBSTR(title, 5) ELSE title END")
      .all<Paper>().then((r) => r.results);
    papersCache = { at: Date.now(), papers };
    papers.catch(() => { papersCache = null; });
  }
  return papersCache.papers;
}

export async function getPaper(db: D1Database, slug: string): Promise<Paper | null> {
  return db.prepare('SELECT * FROM papers WHERE slug = ?').bind(slug).first<Paper>();
}

export async function getIssuesByPaper(
  db: D1Database, slug: string,
  opts: { year?: number; month?: number; page?: number; sort?: string } = {}
): Promise<{ issues: Issue[]; total: number }> {
  const { year, month, page = 1, sort = 'date-asc' } = opts;
  let where = 'WHERE paper_slug = ?';
  const params: (string | number)[] = [slug];
  if (year) { where += ' AND year = ?'; params.push(year); }
  if (month) { where += ' AND month = ?'; params.push(month); }
  const orderBy = sort === 'date-desc' ? 'ORDER BY date DESC' : 'ORDER BY date ASC';
  const offset = (page - 1) * ISSUES_PER_PAGE;
  const [countResult, issueResult] = await Promise.all([
    db.prepare(`SELECT COUNT(*) as total FROM issues ${where}`).bind(...params).first<{ total: number }>(),
    db.prepare(`SELECT * FROM issues ${where} ${orderBy} LIMIT ? OFFSET ?`).bind(...params, ISSUES_PER_PAGE, offset).all<Issue>(),
  ]);
  return { issues: issueResult.results, total: countResult?.total ?? 0 };
}

export async function getIssue(db: D1Database, slug: string, date: string): Promise<Issue | null> {
  return db.prepare('SELECT * FROM issues WHERE paper_slug = ? AND date = ?').bind(slug, date).first<Issue>();
}

export async function getAdjacentIssues(db: D1Database, slug: string, seq: number): Promise<{ prev: Issue | null; next: Issue | null }> {
  const [prev, next] = await Promise.all([
    db.prepare('SELECT * FROM issues WHERE paper_slug = ? AND seq = ?').bind(slug, seq - 1).first<Issue>(),
    db.prepare('SELECT * FROM issues WHERE paper_slug = ? AND seq = ?').bind(slug, seq + 1).first<Issue>(),
  ]);
  return { prev, next };
}

export async function getIssuesByDate(db: D1Database, date: string): Promise<(Issue & { paper_title: string; location: string | null })[]> {
  const { results } = await db.prepare(
    `SELECT i.*, p.title as paper_title, p.location FROM issues i JOIN papers p ON p.slug = i.paper_slug WHERE i.date = ? ORDER BY p.title`
  ).bind(date).all();
  return results as unknown as (Issue & { paper_title: string; location: string | null })[];
}

export async function getIssueRedirect(db: D1Database, slug: string, date: string): Promise<string | null> {
  const row = await db.prepare('SELECT new_date FROM issue_redirects WHERE paper_slug = ? AND old_date = ?')
    .bind(slug, date).first<{ new_date: string }>();
  return row?.new_date ?? null;
}

export async function getIssueNotes(db: D1Database, slug: string, date: string): Promise<IssueNote[]> {
  const { results } = await db.prepare(
    'SELECT kind, note FROM issue_notes WHERE paper_slug = ? AND date = ? ORDER BY rowid'
  ).bind(slug, date).all<IssueNote>();
  return results;
}

export async function getPages(db: D1Database, issueId: string): Promise<Page[]> {
  const { results } = await db.prepare(
    'SELECT id, issue_id, paper_slug, year, page_num, image_url, thumbnail_url, has_text, is_duplicate, printed_page FROM pages WHERE issue_id = ? AND is_duplicate = 0 ORDER BY page_num'
  ).bind(issueId).all<Page>();
  return results;
}

export async function getOneIssuePerYear(db: D1Database, slug: string): Promise<Issue[]> {
  const { results } = await db.prepare(
    `SELECT * FROM issues WHERE paper_slug = ? AND id IN (
       SELECT id FROM issues i2 WHERE i2.paper_slug = issues.paper_slug AND i2.year = issues.year ORDER BY i2.date ASC LIMIT 1
     ) ORDER BY year ASC`
  ).bind(slug).all<Issue>();
  return results;
}

export async function getOneIssuePerMonth(db: D1Database, slug: string, year: number): Promise<Issue[]> {
  const { results } = await db.prepare(
    `SELECT * FROM issues WHERE paper_slug = ? AND year = ? AND id IN (
       SELECT id FROM issues i2 WHERE i2.paper_slug = issues.paper_slug AND i2.year = issues.year AND i2.month = issues.month ORDER BY i2.date ASC LIMIT 1
     ) ORDER BY month ASC`
  ).bind(slug, year).all<Issue>();
  return results;
}

export async function getYearStats(db: D1Database, slug?: string): Promise<YearStat[]> {
  if (slug) {
    const { results } = await db.prepare('SELECT year, COUNT(*) as count FROM issues WHERE paper_slug = ? GROUP BY year ORDER BY year').bind(slug).all<YearStat>();
    return results;
  }
  const { results } = await db.prepare('SELECT year, COUNT(*) as count FROM issues GROUP BY year ORDER BY year').all<YearStat>();
  return results;
}

export async function getMonthStats(db: D1Database, year: number, slug?: string): Promise<{ month: number; count: number }[]> {
  const query = slug
    ? 'SELECT month, COUNT(*) as count FROM issues WHERE year = ? AND paper_slug = ? GROUP BY month ORDER BY month'
    : 'SELECT month, COUNT(*) as count FROM issues WHERE year = ? GROUP BY month ORDER BY month';
  const stmt = slug ? db.prepare(query).bind(year, slug) : db.prepare(query).bind(year);
  const { results } = await stmt.all<{ month: number; count: number }>();
  return results;
}

/** Wrap a token for FTS5: preserve trailing * for prefix search, quote everything else */
function wrapToken(t: string): string {
  const clean = t.replace(/"/g, '');
  if (clean.length > 1 && clean.endsWith('*')) {
    // FTS5 prefix query: must be unquoted, e.g. lynch*
    const stem = clean.slice(0, -1).replace(/[*^:(){}]/g, '');
    return stem.length > 0 ? `${stem}*` : '""';
  }
  // Strip any stray * not at end
  return `"${clean.replace(/\*/g, '')}"`;
}

// Common English words dropped from unquoted multi-word searches (see sanitizeFtsQuery)
const STOPWORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'but', 'by', 'for', 'from', 'had', 'has', 'have', 'he', 'her',
  'his', 'i', 'in', 'is', 'it', 'its', 'of', 'on', 'or', 'she', 'that', 'the', 'their', 'them', 'there',
  'they', 'this', 'to', 'was', 'were', 'which', 'who', 'will', 'with', 'you',
]);

/**
 * Sanitize a user query for FTS5 MATCH.
 * - Convert dotted abbreviations (N.A.A.C.P.) into quoted phrases of single letters
 *   to match how unicode61 tokenizer splits them ("n a a c p")
 * - Strip characters that FTS5 treats as operators
 * - Wrap each resulting token in double quotes so punctuation is literal
 */
function sanitizeFtsQuery(raw: string): { fts: string; dropped: string[]; stopwordsOnly: boolean } {
  // Normalize smart/curly quotes to straight quotes
  let q = raw.replace(/[\u201C\u201D\u201E\u201F\u2033\u2036]/g, '"').replace(/[\u2018\u2019\u201A\u201B\u2032\u2035]/g, "'");
  // Convert dotted abbreviations into quoted phrase of single letters.
  // unicode61 tokenizer splits N.A.A.C.P. into tokens [n, a, a, c, p],
  // so we need to search for "n a a c p" as a phrase to match them consecutively.
  q = q.replace(/\b([A-Za-z]\.){2,}[A-Za-z]?\b/g, (match) => {
    const letters = match.replace(/\./g, '').split('').join(' ');
    return `"${letters}"`;
  });
  // Remove remaining dots
  q = q.replace(/\./g, ' ');
  // Strip FTS5 special characters except * (used for prefix search): ^ : ( ) { }
  q = q.replace(/[\^:(){}]/g, ' ');
  // Split into tokens, preserving quoted phrases
  const parts: { fts: string; word: string; stop: boolean }[] = [];
  const bare = (t: string) => {
    const word = t.toLowerCase().replace(/[^a-z]/g, '');
    return { fts: wrapToken(t), word, stop: !t.endsWith('*') && STOPWORDS.has(word) };
  };
  const quoteRe = /"[^"]*"/g;
  let lastIdx = 0;
  let m: RegExpExecArray | null;
  while ((m = quoteRe.exec(q)) !== null) {
    const before = q.slice(lastIdx, m.index);
    for (const t of before.split(/\s+/).filter((s) => s.length > 0)) {
      parts.push(bare(t));
    }
    parts.push({ fts: m[0], word: '', stop: false }); // already quoted phrase: stopwords inside are kept
    lastIdx = m.index + m[0].length;
  }
  const remaining = q.slice(lastIdx);
  for (const t of remaining.split(/\s+/).filter((s) => s.length > 0)) {
    parts.push(bare(t));
  }
  // Unquoted stopwords are on nearly every page, so requiring them changes almost nothing
  // but makes ranking read their huge posting lists. Drop them unless nothing else is left.
  const stopwordsOnly = parts.length > 0 && parts.every((p) => p.stop);
  const kept = stopwordsOnly ? parts : parts.filter((p) => !p.stop);
  const dropped = stopwordsOnly ? [] : [...new Set(parts.filter((p) => p.stop).map((p) => p.word))];
  return { fts: kept.length > 0 ? kept.map((p) => p.fts).join(' ') : '""', dropped, stopwordsOnly };
}

/** FTS5 expression matching any of the given facet tokens in the facets column. */
function facetClause(tokens: string[]): string {
  return `facets : (${tokens.join(' OR ')})`;
}

async function countUpTo(db: D1Database, match: string, range: [number, number], cap: number, t: Timings, name: string): Promise<number> {
  const { results } = await t.d1(name, db.prepare(
    `SELECT COUNT(*) as n FROM (SELECT rowid FROM ocr_search WHERE ocr_search MATCH ? AND rowid >= ? AND rowid < ? LIMIT ?)`
  ).bind(match, range[0], range[1], cap).all<{ n: number }>());
  return results[0]?.n ?? 0;
}

/**
 * Full-text search over the contentless ocr_search index (schema v2).
 * rowid order is publication order, so year filters are rowid ranges and date sorts
 * are rowid order; paper filters are FTS terms on the facets column. Filtering, date
 * sorting and counting never join pages. (Year facet tokens are also indexed, but OR-ing
 * 31 of them into the query made bm25 score 32 phrases per match: 2x slower ranking.)
 * Only the result page is joined, and its excerpts are built from the R2 OCR JSON.
 */
export async function searchOCR(
  db: D1Database, r2: R2Bucket, query: string, filters: SearchFilters = {}, t: Timings = new Timings(),
  waitUntil?: (p: Promise<unknown>) => void,
): Promise<{
  results: SearchResult[]; total: number;
  /** More than SEARCH_COUNT_CAP results match the filters; total is the cap. */
  totalCapped: boolean;
  /** More than SEARCH_COUNT_CAP results in the full range; paper and year counts are omitted. */
  facetsCapped: boolean;
  paperCounts: Map<string, { title: string; count: number }>;
  yearCounts: { year: number; count: number }[];
  /** Sort actually used: stopword-only searches are sorted by date, not relevance. */
  sort: NonNullable<SearchFilters['sort']>;
  /** Unquoted stopwords dropped from the search. */
  droppedWords: string[];
  stopwordsOnly: boolean;
}> {
  const { papers, page = 1 } = filters;
  const clampYear = (y: number | undefined, dflt: number) =>
    y === undefined || Number.isNaN(y) ? dflt : Math.max(MIN_YEAR, Math.min(MAX_YEAR, y));
  const fromYear = clampYear(filters.fromYear, MIN_YEAR);
  const toYear = Math.max(fromYear, clampYear(filters.toYear, MAX_YEAR));
  const { fts: ftsQuery, dropped: droppedWords, stopwordsOnly } = sanitizeFtsQuery(query);
  // Relevance for a search of only common words ("the") is meaningless and ranking it scores
  // every page (~2 s); date order reads the index in order and stops after one page.
  const requested = filters.sort ?? 'relevance';
  const sort = stopwordsOnly && requested === 'relevance' ? 'date-asc' : requested;
  const offset = (Math.max(1, page) - 1) * ITEMS_PER_PAGE;

  // The full range is always applied: the archive has issues outside MIN_YEAR..MAX_YEAR
  const baseMatch = `ocr_text : (${ftsQuery})`;
  const baseRange: [number, number] = [yearStartId(MIN_YEAR), yearStartId(MAX_YEAR + 1)];
  const range: [number, number] = [yearStartId(fromYear), yearStartId(toYear + 1)];
  let filteredMatch = baseMatch;
  const paperTokens = (papers ?? []).map((p) => paperFacet(p.toLowerCase().replace(/[^a-z0-9-]/g, ''))).filter((t) => t.length > 1);
  if (paperTokens.length > 0) filteredMatch += ` AND ${facetClause(paperTokens)}`;
  const isFiltered = filteredMatch !== baseMatch || range[0] !== baseRange[0] || range[1] !== baseRange[1];

  const [order, outerOrder] = sort === 'date-asc' ? ['rowid ASC', 'm.id ASC']
    : sort === 'date-desc' ? ['rowid DESC', 'm.id DESC'] : ['rank', 'm.r'];
  const phase1 = Date.now();
  const [main, filteredCount, baseCount] = await Promise.all([
    t.d1('d1_results', db.prepare(
      `SELECT pg.page_num, pg.printed_page, pg.image_url, i.id as issue_id, i.date, i.thumbnail_url, i.ocr_excerpt, i.paper_slug,
              p.title as paper_title, p.location
       FROM (SELECT rowid AS id, rank AS r FROM ocr_search WHERE ocr_search MATCH ? AND rowid >= ? AND rowid < ?
             ORDER BY ${order} LIMIT ? OFFSET ?) m
       JOIN pages pg ON pg.id = m.id JOIN issues i ON i.id = pg.issue_id JOIN papers p ON p.slug = i.paper_slug
       ORDER BY ${outerOrder}`
    ).bind(filteredMatch, range[0], range[1], ITEMS_PER_PAGE, offset).all<Omit<SearchResult, 'excerpt'> & { image_url: string }>()),
    countUpTo(db, filteredMatch, range, SEARCH_COUNT_CAP + 1, t, 'd1_count'),
    isFiltered ? countUpTo(db, baseMatch, baseRange, SEARCH_COUNT_CAP + 1, t, 'd1_count_base') : Promise.resolve(-1),
  ]);
  t.add('phase1', Date.now() - phase1, 'results+counts');
  const unfilteredCount = isFiltered ? baseCount : filteredCount;

  const terms = queryTerms(ftsQuery);
  const facetsCapped = unfilteredCount > SEARCH_COUNT_CAP;
  // Excerpts (R2 reads) and the facet query (D1) are independent: run them together.
  const phase2 = Date.now();
  let r2Max = 0;
  let r2Bytes = 0;
  let cacheHits = 0;
  const [results, groups] = await Promise.all([
    t.time('excerpts', Promise.all(main.results.map(async ({ image_url, ...r }): Promise<SearchResult> => {
      const start = Date.now();
      const text = await fetchPageText(r2, image_url, waitUntil, (src) => { if (src === 'cache') cacheHits++; }).catch(() => '');
      r2Max = Math.max(r2Max, Date.now() - start);
      r2Bytes += text.length;
      return { ...r, excerpt: buildSnippet(text, terms) };
    })), () => `n=${main.results.length} cached=${cacheHits} slowest=${r2Max}ms text=${Math.round(r2Bytes / 1024)}KB`),
    facetsCapped
      ? Promise.resolve([])
      // Paper counts honor the year filter only; the histogram ignores both filters.
      : t.d1('d1_facets', db.prepare(
        `SELECT pg.paper_slug, p.title, pg.year, COUNT(*) as count
         FROM ocr_search JOIN pages pg ON pg.id = ocr_search.rowid JOIN papers p ON p.slug = pg.paper_slug
         WHERE ocr_search MATCH ? AND ocr_search.rowid >= ? AND ocr_search.rowid < ?
         GROUP BY pg.paper_slug, pg.year`
      ).bind(baseMatch, baseRange[0], baseRange[1]).all<{ paper_slug: string; title: string; year: number; count: number }>()).then((r) => r.results),
  ]);
  t.add('phase2', Date.now() - phase2, 'excerpts+facets');

  const paperCounts = new Map<string, { title: string; count: number }>();
  const yearCounts: { year: number; count: number }[] = [];
  {
    const yearTotals = new Map<number, number>();
    for (const g of groups) {
      yearTotals.set(g.year, (yearTotals.get(g.year) ?? 0) + g.count);
      if (g.year < fromYear || g.year > toYear) continue;
      const pc = paperCounts.get(g.paper_slug);
      if (pc) pc.count += g.count;
      else paperCounts.set(g.paper_slug, { title: g.title, count: g.count });
    }
    for (const [year, count] of [...yearTotals.entries()].sort((a, b) => a[0] - b[0])) yearCounts.push({ year, count });
  }
  const sortedPapers = new Map([...paperCounts.entries()].sort((a, b) => b[1].count - a[1].count));

  return {
    results,
    total: Math.min(filteredCount, SEARCH_COUNT_CAP),
    totalCapped: filteredCount > SEARCH_COUNT_CAP,
    facetsCapped,
    paperCounts: sortedPapers,
    yearCounts,
    sort,
    droppedWords,
    stopwordsOnly,
  };
}

export async function getIssueUrlsForPaper(db: D1Database, slug: string): Promise<{ slug: string; date: string }[]> {
  const { results } = await db.prepare('SELECT paper_slug as slug, date FROM issues WHERE paper_slug = ? ORDER BY date').bind(slug).all<{ slug: string; date: string }>();
  return results;
}

export async function getAllPaperSlugs(db: D1Database): Promise<string[]> {
  const { results } = await db.prepare('SELECT slug FROM papers ORDER BY slug').all<{ slug: string }>();
  return results.map((r) => r.slug);
}
