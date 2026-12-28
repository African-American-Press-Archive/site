import { Hono } from 'hono';
import type { Env } from './types';
import home from './handlers/home';
import papers from './handlers/papers';
import dateBrowse from './handlers/date-browse';
import about from './handlers/about';
import guides from './handlers/guides';
import sitemap from './handlers/sitemap';
import search from './handlers/search';
import { handleOcrCron } from './handlers/ocr-cron';
import { extractText } from './lib/ocr-text';
import { requireAdmin } from './lib/admin-auth';
import { setPageText, markDuplicate } from './db/ocr-writes';
import { notFoundPage, errorPage } from './templates/error-page';

const app = new Hono<{ Bindings: Env }>();

// Canonical host: redirect beta.* and www.* to apex with a 301
app.use('*', async (c, next) => {
  const url = new URL(c.req.url);
  if (url.hostname === 'beta.dangerouspress.org' || url.hostname === 'www.dangerouspress.org') {
    url.hostname = 'dangerouspress.org';
    return c.redirect(url.toString(), 301);
  }
  // Retired legacy GitHub Pages site: map its old paths onto the new routes
  if (url.hostname === 'archive.dangerouspress.org') {
    const paper = url.pathname.match(/^\/newspapers\/([\w-]+)\.html$/);
    let path = '/';
    if (paper) path = `/papers/${paper[1]}`;
    else if (url.pathname.startsWith('/about')) path = '/about';
    return c.redirect(`https://dangerouspress.org${path}`, 301);
  }
  return next();
});

// Canonical path: strip trailing slash (e.g. /papers/foo/ → /papers/foo) with a 301.
// External links (legacy archive.dangerouspress.org, search results, manual typing)
// often include trailing slashes; Hono's :slug routes don't match them and would 404.
app.use('*', async (c, next) => {
  const url = new URL(c.req.url);
  if (url.pathname.length > 1 && url.pathname.endsWith('/')) {
    url.pathname = url.pathname.replace(/\/+$/, '');
    return c.redirect(url.toString(), 301);
  }
  return next();
});

// Edge cache: serve GETs from caches.default when handlers emit "Cache-Control: public".
// Admin/POST/etc. are skipped because their handlers don't set a public cache-control.
app.use('*', async (c, next) => {
  if (c.req.method !== 'GET') return next();
  if (c.req.path.startsWith('/admin')) return next();

  const cacheKey = new Request(c.req.url, { method: 'GET', headers: c.req.raw.headers });
  const cache = caches.default;
  const lookupStart = Date.now();
  const hit = await cache.match(cacheKey);
  const lookup = Date.now() - lookupStart;
  const colo = (c.req.raw.cf as { colo?: string } | undefined)?.colo ?? '?';
  if (hit) {
    // Replace the stored timings (from the original miss) with this hit's
    const res = new Response(hit.body, hit);
    res.headers.set('Server-Timing', `edge_cache;dur=${lookup};desc="HIT ${colo}"`);
    return res;
  }

  await next();
  const res = c.res;
  const st = res?.headers.get('Server-Timing');
  if (st) res.headers.set('Server-Timing', `edge_cache;dur=${lookup};desc="MISS ${colo}", ${st}`);
  const cc = res?.headers.get('cache-control') ?? '';
  if (res && res.status === 200 && /\bpublic\b/.test(cc) && !/\bno-store\b/.test(cc)) {
    c.executionCtx.waitUntil(cache.put(cacheKey, res.clone()));
  }
});

app.route('/', home);
app.route('/papers', papers);
app.route('/date', dateBrowse);
app.route('/about', about);
app.route('/guides', guides);
app.route('/search', search);
app.route('/', sitemap);

// Serve image download with Content-Disposition via R2 binding (no extra external fetch)
app.get('/download/*', async (c) => {
  const path = c.req.path.replace('/download/', '');
  const obj = await c.env.R2.get(path);
  if (!obj) return c.text('not found', 404);
  const filename = c.req.query('fn') || 'page.jpg';
  const headers: Record<string, string> = {
    'Content-Type': obj.httpMetadata?.contentType || 'image/jpeg',
    'Content-Disposition': `attachment; filename="${filename}"`,
    'Cache-Control': 'public, max-age=86400',
  };
  if (obj.size) headers['Content-Length'] = String(obj.size);
  return new Response(obj.body, { headers });
});

// Proxy OCR JSON from R2 (avoids CORS issues when viewer fetches from workers.dev)
app.get('/ocr/*', async (c) => {
  const path = c.req.path.replace('/ocr/', '');
  // Word boxes for search highlights (page_NN.words.json) and the page's ALTO
  // (page_NN.alto.xml), read through the R2 binding
  if (path.endsWith('.words.json') || path.endsWith('.alto.xml')) {
    const xml = path.endsWith('.alto.xml');
    const obj = c.req.method === 'HEAD' ? await c.env.R2.head(path) : await c.env.R2.get(path);
    if (!obj) return c.json({ error: 'not found' }, 404);
    return new Response(c.req.method === 'HEAD' ? null : (obj as R2ObjectBody).body, {
      headers: {
        'Content-Type': xml ? 'application/xml; charset=utf-8' : 'application/json',
        'Cache-Control': 'public, max-age=86400',
        'Access-Control-Allow-Origin': '*',
      },
    });
  }
  const r2Url = `https://pages.dangerouspress.org/${path}`;
  const resp = await fetch(r2Url);
  if (!resp.ok) return c.json({ error: 'not found' }, 404);
  const data = await resp.json();
  return c.json(data, 200, {
    'Cache-Control': 'public, max-age=86400',
    'Access-Control-Allow-Origin': '*',
  });
});

// The /admin routes that write need the admin token
app.use('/admin/ocr-index', requireAdmin);
app.use('/admin/ocr-run', requireAdmin);

// OCR indexing status
app.get('/admin/ocr-status', async (c) => {
  const db = c.env.DB;
  const [total, indexed, missing] = await Promise.all([
    db.prepare('SELECT COUNT(*) as n FROM pages').first<{ n: number }>(),
    db.prepare('SELECT COUNT(*) as n FROM pages WHERE has_text = 1').first<{ n: number }>(),
    db.prepare('SELECT COUNT(*) as n FROM pages WHERE has_text = 0 AND is_duplicate = 0').first<{ n: number }>(),
  ]);
  const excerpts = await db.prepare('SELECT COUNT(*) as n FROM issues WHERE ocr_excerpt IS NOT NULL').first<{ n: number }>();
  const lastRun = await db.prepare("SELECT value FROM ocr_stats WHERE key = 'last_run'").first<{ value: string }>().catch(() => null);
  const r2Totals = await db.prepare("SELECT value FROM ocr_stats WHERE key = 'r2_totals'").first<{ value: string }>().catch(() => null);

  return c.json({
    total_pages: total?.n ?? 0,
    pages_with_ocr: indexed?.n ?? 0,
    pages_missing_ocr: missing?.n ?? 0,
    issues_with_excerpt: excerpts?.n ?? 0,
    pct_indexed: total?.n ? Math.round((indexed?.n ?? 0) / total.n * 100) : 0,
    cron: {
      last_run: lastRun ? JSON.parse(lastRun.value) : null,
      r2_totals: r2Totals ? JSON.parse(r2Totals.value) : null,
    },
  });
});

// Webhook: index a single OCR JSON from R2 into D1
// Called by OCR pipeline after uploading to R2
// Needs "Authorization: Bearer <ADMIN_TOKEN>"
// POST /admin/ocr-index { "key": "chicago-defender/1919/1919-07-26/page_01.json" }
app.post('/admin/ocr-index', async (c) => {
  try {
    const body = await c.req.json<{ key?: string; keys?: string[] }>();
    const keys = body.keys ?? (body.key ? [body.key] : []);
    if (!keys.length) return c.json({ error: 'Provide "key" or "keys"' }, 400);

    const db = c.env.DB;
    const r2 = c.env.R2;
    let indexed = 0;
    let skipped = 0;
    let deduped = 0;

    for (const key of keys) {
      const imageUrl = 'https://pages.dangerouspress.org/' + key.replace(/\.json$/, '.jpg');

      // Find matching page in D1
      const page = await db
        .prepare('SELECT p.id, p.issue_id, p.page_num, p.paper_slug, p.year FROM pages p WHERE p.image_url = ?')
        .bind(imageUrl)
        .first<{ id: number; issue_id: string; page_num: number; paper_slug: string; year: number }>();
      if (!page) { skipped++; continue; }

      // Fetch OCR JSON from R2
      const obj = await r2.get(key);
      if (!obj) { skipped++; continue; }

      let data: any;
      try { data = await obj.json(); } catch { skipped++; continue; }

      // Duplicate scans (flagged by the OCR dedup pass) must not appear in search.
      // Drop it from the FTS index and set is_duplicate so the issue viewer excludes it.
      if (data.is_duplicate === true) {
        await markDuplicate(db, page.id);
        deduped++;
        continue;
      }

      const text = extractText(data);
      if (!text) { skipped++; continue; }

      // Index the text (it stays in R2; D1 keeps only the FTS index)
      await setPageText(db, page, text);

      // Update issue excerpt for front pages
      if (page.page_num === 1) {
        const excerpt = text.length > 300 ? text.slice(0, 300).replace(/\s+\S*$/, '') : text;
        await db.prepare('UPDATE issues SET ocr_excerpt = ? WHERE id = ?').bind(excerpt, page.issue_id).run();
      }
      indexed++;
    }
    return c.json({ indexed, skipped, deduped, total: keys.length });
  } catch (e: any) {
    return c.json({ error: e.message }, 500);
  }
});

// Manually trigger OCR cron (smaller batch for HTTP request time limits)
app.get('/admin/ocr-run', async (c) => {
  try {
    const result = await handleOcrCron(c.env, 100);
    return c.json({ result });
  } catch (e: any) {
    return c.json({ error: e.message, stack: e.stack }, 500);
  }
});

app.notFound((c) => c.html(notFoundPage(), 404));
app.onError((err, c) => {
  console.error('Unhandled error:', err);
  return c.html(errorPage(), 500);
});

export default {
  fetch: app.fetch,
  async scheduled(event: ScheduledEvent, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(handleOcrCron(env).then((msg) => console.log(msg)));
  },
};
