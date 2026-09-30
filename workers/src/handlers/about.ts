import { Hono } from 'hono';
import type { Env } from '../types';
import { aboutPage } from '../templates/about-page';
import { getAllPapers } from '../db/queries';

const about = new Hono<{ Bindings: Env }>();

about.get('/', async (c) => {
  const papers = await getAllPapers(c.env.DB);
  // Get page counts per paper
  const { results: pageCounts } = await c.env.DB.prepare(
    `SELECT i.paper_slug, SUM(i.page_count) as pages
     FROM issues i GROUP BY i.paper_slug`
  ).all<{ paper_slug: string; pages: number }>();
  const pageMap = new Map(pageCounts.map(r => [r.paper_slug, r.pages]));
  return c.html(aboutPage(papers, pageMap), 200, { 'Cache-Control': 'public, max-age=3600' });
});

export default about;
