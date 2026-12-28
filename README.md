# Dangerous Press

Source for [dangerouspress.org](https://dangerouspress.org), a searchable archive of African American newspapers from the early twentieth century.

As of December 27, 2026, the archive holds:

| | Count |
|---|---|
| Newspapers | 123 |
| Issues | 35,398 |
| Pages | 258,906 |
| Pages with OCR text | 255,561 |

Most page images come from public digital newspaper collections, chiefly the Library of Congress's Chronicling America. Each paper's page on the site names its source. The text of each page comes from layout detection plus a vision-language OCR model (see the site's [About](https://dangerouspress.org/about) page).

## Repository layout

- **`workers/`** is the live site: a Cloudflare Worker built with Hono that renders HTML on the server, with D1 for metadata and full-text search and R2 for page images and OCR JSON.
  - `src/handlers/`: routes (home, papers, issues, date browsing, search, guides, about, sitemap)
  - `src/templates/`: server-rendered HTML
  - `src/db/`: schema, migrations, and queries
  - `src/public/`: static JS and CSS (the page viewer)
  - `scripts/`: Python ingest CLIs (`ingest.py`, `d1v2.py`, `set-sources.py`, `set-issue-notes.py`, topic-guide pipeline in `scripts/guides/`)
  - `guides/`: data and drafts for the topic guides at `/guides/<slug>`
  - `paper-descriptions/`: the paper descriptions, uploaded with `scripts/upload-descriptions.py`
  - `data/`: issue notes, the LCCN table (`titles-review.csv`) and the export for oni-next (`data/oni-next/`)
- **`docs/`** holds memos on the OCR pipeline.

The original static GitHub Pages site that used to live in the repo root was removed in December 2026; it is still in the git history.

## Development

```sh
cd workers
npm install
npm run dev                 # local dev against a local D1
npx wrangler deploy         # deploy to dangerouspress.org
npm run db:migrate:remote   # apply src/db/schema.sql to the remote D1 (idempotent)
```

`workers/wrangler.toml` defines the routes and bindings. See `CLAUDE.md` for conventions (page ids, the FTS index, edge caching) and known gotchas.

## Adding content

Ingest runs through the Python CLIs in `workers/scripts/`, which write to D1 via wrangler's remote execute:

```sh
cd workers
python3 scripts/ingest.py add-paper  --slug chicago-defender --title "Chicago Defender" --location "Chicago, Illinois" --remote
python3 scripts/ingest.py add-issues --paper chicago-defender --source /path/to/jpg-dirs --remote
python3 scripts/ingest.py add-ocr    --paper chicago-defender --remote
```

Page images are served from the R2 bucket at `pages.dangerouspress.org`.
