import { Hono } from 'hono';
import type { Env, SearchFilters } from '../types';
import { MIN_YEAR, MAX_YEAR } from '../types';
import { searchOCR, getAllPapers } from '../db/queries';
import { searchResultsPage } from '../templates/search-results-page';
import { errorPage } from '../templates/error-page';
import { Timings } from '../lib/timing';

const search = new Hono<{ Bindings: Env }>();

search.get('/', async (c) => {
  const query = c.req.query('q')?.trim() ?? '';
  if (!query) return c.redirect('/', 302);

  const fromParam = c.req.query('from');
  const toParam = c.req.query('to');
  const sortParam = c.req.query('sort') as SearchFilters['sort'] | undefined;
  const pageParam = c.req.query('page');
  // Hono's c.req.queries() returns an array of values for a repeated param
  const paperParams: string[] = c.req.queries('paper') ?? [];

  const filters: SearchFilters = {
    fromYear: fromParam ? parseInt(fromParam, 10) : MIN_YEAR,
    toYear: toParam ? parseInt(toParam, 10) : MAX_YEAR,
    papers: paperParams.length > 0 ? paperParams : undefined,
    sort: sortParam && ['relevance', 'date-asc', 'date-desc'].includes(sortParam) ? sortParam : 'relevance',
    page: pageParam ? parseInt(pageParam, 10) : 1,
  };

  try {
    const t = new Timings();
    const [{ results, total, totalCapped, facetsCapped, paperCounts, yearCounts, sort, droppedWords, stopwordsOnly }, allPapers] = await Promise.all([
      searchOCR(c.env.DB, c.env.R2, query, filters, t, (p) => c.executionCtx.waitUntil(p)),
      t.time('d1_papers', getAllPapers(c.env.DB)),
    ]);

    const html = searchResultsPage(query, results, total, filters, paperCounts, allPapers, yearCounts, facetsCapped, totalCapped,
      { sort, droppedWords, stopwordsOnly });

    return c.html(html, 200, {
      'Cache-Control': 'public, max-age=3600',
      'Server-Timing': t.header(),
    });
  } catch (err) {
    console.error('Search error:', err);
    return c.html(errorPage(), 500);
  }
});

export default search;
