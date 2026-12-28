import { Hono } from 'hono';
import type { Env } from '../types';
import { getAllPaperSlugs, getIssueUrlsForPaper } from '../db/queries';

const BASE = 'https://dangerouspress.org';

function sitemapXml(urls: string[]): string {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  ${urls.join('\n  ')}\n</urlset>`;
}

function urlEntry(loc: string, lastmod?: string, changefreq?: string): string {
  return `<url><loc>${loc}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ''}${changefreq ? `<changefreq>${changefreq}</changefreq>` : ''}</url>`;
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

function sitemapIndex(sitemapUrls: string[]): string {
  const maps = sitemapUrls
    .map((url) => `<sitemap><loc>${url}</loc></sitemap>`)
    .join('\n  ');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  ${maps}\n</sitemapindex>`;
}

const sitemap = new Hono<{ Bindings: Env }>();

// GET /sitemap.xml — sitemap index
sitemap.get('/sitemap.xml', async (c) => {
  try {
    const slugs = await getAllPaperSlugs(c.env.DB);
    const urls = [
      `${BASE}/sitemap/static.xml`,
      ...slugs.map((s) => `${BASE}/sitemap/${s}.xml`),
    ];
    return c.text(sitemapIndex(urls), 200, {
      'Content-Type': 'application/xml; charset=utf-8',
    });
  } catch (err) {
    console.error('Sitemap index error:', err);
    return c.text('Sitemap error', 500);
  }
});

// GET /sitemap/static.xml — static pages
sitemap.get('/sitemap/static.xml', (c) => {
  const lastmod = today();
  const urls = [
    urlEntry(`${BASE}/`, lastmod, 'weekly'),
    urlEntry(`${BASE}/papers`, lastmod, 'weekly'),
    urlEntry(`${BASE}/about`, lastmod, 'monthly'),
    urlEntry(`${BASE}/search`, lastmod, 'monthly'),
  ];
  return c.text(sitemapXml(urls), 200, {
    'Content-Type': 'application/xml; charset=utf-8',
  });
});

// GET /sitemap/:slug.xml — per-paper issue URLs
sitemap.get('/sitemap/:filename', async (c) => {
  const filename = c.req.param('filename');
  if (!filename.endsWith('.xml')) {
    return c.text('Not found', 404);
  }
  const slug = filename.slice(0, -4); // strip .xml

  try {
    const issues = await getIssueUrlsForPaper(c.env.DB, slug);
    if (issues.length === 0) {
      return c.text('Not found', 404);
    }
    // Paper-detail lastmod = today so Google recrawls as new issues are ingested.
    // Issue-page lastmod = the issue date — stable and distinct per URL.
    const urls = [
      urlEntry(`${BASE}/papers/${slug}`, today(), 'monthly'),
      ...issues.map((i) => urlEntry(`${BASE}/papers/${i.slug}/${i.date}`, i.date, 'never')),
    ];
    return c.text(sitemapXml(urls), 200, {
      'Content-Type': 'application/xml; charset=utf-8',
    });
  } catch (err) {
    console.error('Per-paper sitemap error:', err);
    return c.text('Sitemap error', 500);
  }
});

export default sitemap;
