# CLAUDE.md

This repository contains two codebases:

- **`workers/`** — the live Cloudflare Worker serving https://dangerouspress.org. **This is the main site.** Hono + D1 + R2 + server-rendered HTML, Workers Static Assets for JS/CSS.
- **repo root** — the legacy vanilla-JS GitHub Pages site, now archived at https://archive.dangerouspress.org. Kept as a historical snapshot; its `robots.txt` is `Disallow: /` so crawlers ignore it.

## Active branch

Development happens on `feat/workers-rewrite`. `main` still contains the legacy static site and has **not yet been merged** with the Workers rewrite. When merging, the `CNAME` file must end up as `archive.dangerouspress.org` — GitHub Pages auto-rewrote main's CNAME during the 2026-05-10 cutover, and the branch's stale value should not win that merge.

## Deploying the Worker

```sh
cd workers
npx wrangler deploy           # deploy to dangerouspress.org / www / beta
npm run db:migrate:remote     # apply src/db/schema.sql to remote D1 (idempotent)
npm run dev                   # local dev against local D1
```

`workers/wrangler.toml` is the source of truth for routes and bindings. Don't manually add A/CNAME records in Cloudflare for `dangerouspress.org` or `www` — wrangler manages those, and it refuses to deploy if conflicting records exist.

## Domains and routing

| Host | Serves |
|---|---|
| `dangerouspress.org` | Worker (canonical) |
| `www.dangerouspress.org` | Worker → 301 to apex |
| `beta.dangerouspress.org` | Worker → 301 to apex |
| `archive.dangerouspress.org` | Old GitHub Pages site (`African-American-Press-Archive/site`, `main`) |
| `pages.dangerouspress.org` | R2 bucket, direct image hosting |

## Bindings

- D1: `dangerouspress-db` → `env.DB`
- R2: `african-american-press-archive` → `env.R2` (also exposed at `pages.dangerouspress.org`)
- Static assets: `workers/src/public/` → `env.ASSETS`

## Conventions

- All canonical URLs in templates use `https://dangerouspress.org`.
- Edge cache lives in `workers/src/index.ts`. It caches GET responses **only when the handler emits `Cache-Control: public`** — to make a new route cacheable at the edge, add that header on the response.
- FTS5 search is wired through triggers on the `pages` table in `src/db/schema.sql`. Schema changes that touch `pages.ocr_text` must keep the `pages_ai`/`pages_ad`/`pages_au` triggers consistent.
- Ingest is Python CLIs in `workers/scripts/`, not an admin API. They talk to D1 via wrangler's remote execute.

## Gotchas

- `wrangler deploy` bundles via esbuild and does **not** run `tsc`. There's a pre-existing strict-null warning in `workers/src/templates/paper-detail-page.ts:127` (`paper.description` possibly null) that is guarded at runtime by `showDescription` on line 111. Don't refactor that block without preserving the runtime guard.
- The image hostname `pages.dangerouspress.org` is hardcoded in templates and viewer JS. The R2 binding gives the Worker direct access, but browser fetches use the public hostname. Keep both paths in mind when changing image URLs.
- `workers_dev = false` in `wrangler.toml` is intentional — the Worker is not exposed at `*.workers.dev` to avoid duplicate-content URLs.
