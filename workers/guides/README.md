# Topic guides

A topic guide is a short, curated list of primary sources from the archive about one
bounded subject (an event, a campaign, a controversy). It is grouped into periods, and each
entry gets a one-line description and a link to the page. It is meant for readers who don't know
what to search for.

The first guide is `brownsville/`. Its `notes.md` records what worked and what didn't.

## Layout

Each topic lives in `guides/<slug>/`:

| File | What it is | Committed? |
|---|---|---|
| `topic.json` | Scope: dates, queries, regexes, periods, triage context | yes |
| `work/fts_hits.jsonl` | Page hits from site full-text search | no |
| `work/embed_hits.jsonl` | Front-page article hits from embeddings | no |
| `work/ocr/` | Cached OCR JSON from R2 | no |
| `work/candidates.jsonl` | Article-level candidates from current OCR | no |
| `work/clusters.jsonl` | Candidates after tier filter + reprint clustering | no |
| `work/screen_*`, `work/read_*` | Subagent batches (in) and labels (out) | out: yes |
| `work/triaged.jsonl` | Everything merged: the curation table | yes |
| `selection.json` | Curator's picks: intro, period context, entry ids (+ optional overrides) | yes |
| `guide.json` | Rendered structured guide (for a Worker template) | yes |
| `guide.md` | Rendered guide for review | yes |
| `notes.md` | Recall check, numbers, lessons for the next topic | yes |

Scripts are in `workers/scripts/guides/`. Run them from `workers/`.

## Pipeline

```
topic.json
  ├─ fts_harvest.py ─────┐   all pages, current OCR, via the public site search
  └─ embed_harvest.py ───┤   front pages only, older-OCR embeddings (recall for no-keyword articles)
                         ▼
                   candidates.py      fetch OCR from R2, split pages into articles, keep anchor matches
                         ▼
                   dedupe.py          evidence tiers + fold reprints (text overlap within 45 days)
                         ▼
             batches.py … screen      snippets, 250/batch ─► Sonnet/Haiku subagents ─► screen_out/
                         ▼
             batches.py … read        full article + neighboring page text, capped per paper×period,
                                      25/batch ─► Sonnet subagents ─► read_out/
                         ▼
                   merge.py           ─► triaged.jsonl
                         ▼
                   curation (Opus, in conversation) ─► selection.json
                         ▼
                   render_guide.py    ─► guide.json + guide.md
```

### 0. Scope: `topic.json`

Write the event up in a paragraph (`triage_context`). Say what it is **not**: other towns
with the same name, people with the same name. Fix the date window, with a short
lead-in and an epilogue, and 4–6 **periods** with explicit date boundaries.

Read the scholarship on the press reaction first, if there is any. It gives you a
list of known pieces (paper and date) to check recall against at the end. For
Brownsville this was Wynne, "Brownsville: The Reaction of the Negro Press," *Phylon*
1972 (`../dangerouspress-frontpages/Wynne-BrownsvilleReactionNegro-1972.md`).

- `fts_queries`: site search syntax. Words are ANDed, `"phrases"` are quoted, and `word*` is a
  prefix match. Use a prefix for the main term so it catches OCR variants (`brownsv*`), and add
  queries for key people, units, places and organizations, plus spelling variants
  (`"Mingo Sanders"` / `"Mingo Saunders"`).
- `embed_queries`: 8–12 sentences in period language ("colored soldiers," "the
  President's order").
- `anchor_terms`: regex. An article on an FTS-hit page must match it to become a candidate.
- `tiers`: regexes for strong/medium/weak evidence (see `dedupe.py`). Articles matching none
  are dropped unless an embedding found them.

### 1. Recall

```sh
python3 -u scripts/guides/fts_harvest.py guides/<slug>                       # keyword search, all pages
python3 -u scripts/guides/fts_harvest.py guides/<slug> --extension aftermath # the years after date_to
python3 scripts/guides/ll_harvest.py guides/<slug>                           # Longleaf semantic search, all pages
python3 scripts/guides/ll_harvest.py guides/<slug> --extension aftermath
uv run scripts/guides/embed_harvest.py guides/<slug>                         # fallback: front pages only
```

- **Keyword search** goes through `https://dangerouspress.org/search`, not D1, so it needs no
  Cloudflare auth and covers every page with current OCR.
- **Every guide gets an aftermath.** `--extension aftermath` reruns the topic's own queries for
  the years after `date_to`, through 1930, unless `topic.json` defines its own `aftermath`
  extension. Add a matching period to `topic.json`, plus a `period_screen_notes` entry saying
  that the topic there is memory and reuse.
- **Semantic search** uses the Longleaf index: Qwen3-Embedding-4B over every article chunk on
  every page. See `../Longleaf Embeddings Updating and Searching.md`. Start the server with
  `ssh longleaf 'cd /work/users/n/c/ncaren/klansmen && sbatch run_server.sl'`; it's ready in
  about five minutes once it gets a node. **Don't search while an `ocr_index` rebuild is
  running.** `ll_harvest.py` sends `embed_queries` (plus any `ll_queries`) and logs each call
  with the caller `topic-guide:<slug>`.
- **Front-page embeddings** (`embed_harvest.py`, older OCR) are only a fallback for when
  Longleaf is down.

The text always comes from current OCR in step 2.

### 2. Candidates and reprints

```sh
uv run scripts/guides/candidates.py guides/<slug>
python3 scripts/guides/dedupe.py guides/<slug>
```

`candidates.py` resolves each paper's R2 prefix from a live issue page, because site slugs
and R2 prefixes differ for some papers (`chicago-broad-ax` → `broad-ax/`). Ids and URLs always
use site slugs. It then splits pages into articles with the front-page topic model's segmenter
(`segment.py`, copied verbatim). `dedupe.py` assigns tiers and clusters near-identical texts
(6-word shingle containment ≥ 0.3, dates within 45 days). Each cluster keeps its earliest copy
as the representative, plus a list of all the papers that ran it, which the guide can show as
"also in …". Big clusters are often a paper repeating a standing box week after week, not wire copy.

### 3. Screen (cheap, wide)

```sh
uv run --with numpy python scripts/guides/batches.py guides/<slug> screen    # 250 snippets/batch
```

One subagent per batch, using `scripts/guides/SCREEN_PROMPT.md`. Each one writes
`work/screen_out/NNN.json` with `core | mention | no` and genre. The concurrency limit is
20 subagents. Launch in waves. **Give each agent its own scratch folder** (e.g.
`<scratchpad>/screen_007/`) and tell it to keep helper scripts there. On the Wells-Barnett run,
agents sharing one folder overwrote each other's `show.py` and three had to redo items.

**Check every screen run before using it:**

```sh
python3 scripts/guides/check_out.py guides/<slug> screen --fixup --recheck-no
```

Haiku screeners drop lines while reporting a full count (2–8 per batch of 250), and on
the Emancipation guide some batches marked obvious anniversary notices "no." "No" is the only
label that removes an item, so this step puts every missing item and every "no" into new
batches for Sonnet. Later batches override earlier labels at merge. Also read each hand-back,
and rerun any batch whose agent mentions keywords, patterns or heuristics.

**Model choice:** on the same 250 snippets, Haiku agreed with Sonnet 83% of the time. It recovered
130 of Sonnet's 132 core items as core or mention, but it dropped one line. **Haiku is fine for
the screen if you keep both core and mention and validate the ids.**

### 4. Read (careful, narrow)

```sh
uv run --with numpy python scripts/guides/batches.py guides/<slug> read      # 25 items/batch
```

This takes the screen's core items and caps them at 8 per (paper, period). A **focus paper**
gets 24. That's a paper with at least 16 core items in a period and at least 15% of the period's
core items (`--focus-share`), usually a paper covering an event in its own city. Within the cap, it prefers the
paper's own voice (editorials, letters, speeches, resolutions, poems), then reprinted items,
then longer ones. Each item carries the full article text plus the end of the previous article
and the start of the next on the same page, which repairs bad segmentation (lost headlines,
split articles). Sonnet subagents use `scripts/guides/READ_PROMPT.md` and write
`work/read_out/NNN.json` with relevance, genre, origin, quality 0–3, the cleaned headline, a
≤25-word description, a quote, people, and notes.

```sh
python3 scripts/guides/merge.py guides/<slug>     # -> work/triaged.jsonl + summary
```

**Incremental reruns:** after changing queries or fixing candidates, rerun `dedupe.py`, then
`batches.py … screen --only-new` and `batches.py … read --only-new`. These label only clusters
that have no labels yet and are not already queued in an existing batch file, so you can add a
second read pass (e.g. `--periods twenties --relevance core,mention --per-paper-period 40`)
before the first pass finishes. `merge.py` re-keys old labels if cluster representatives moved.

### 5. Curate and write

Curation and writing happen in the conversation, with Opus reading `triaged.jsonl`. Aim for
roughly 40–70 entries. For each period, pick:
- The pieces that set the agenda (first reports, defining editorials)
- A spread of papers and regions, and of genres: news, editorial, letters, sermons and
  speeches, mass-meeting resolutions, poems, cartoons
- The paper's own voice over wire copy. For wire stories, list one copy and note how widely
  it ran.

Write `selection.json`: an intro, a `context` paragraph per period, an optional `about`, and
entry ids. **The guide must stand on its own.** The intro is an overview of the whole story,
from first event to last, the way the Brownsville intro runs from the shooting to the 1972
reversal. Open on a concrete scene when one exists. Keep search tips (name variants,
look-alike people, addresses) and notes on method ("a selection from N articles",
"descriptions come from machine-read text") out of the intro. Put them in `about`, which
renders as a closing "About this guide" section. Brownsville keeps its method line up
front, by choice.

Entries: add a
`description`, `headline` or `note` only where you want to override the triage text, and
`region` (an OCR region index) when the piece is a passage inside a longer article.

Before choosing, check each key event for items the screen kept but the read never saw. The
per-paper cap can hide a paper's coverage of its own city, as happened with the New York Age
and the 1913 New York exposition. Read those directly. `scripts/guides/keyevent_batches.py guides/<slug> -p REGEX -p REGEX`
does this: it finds items the screen kept but no read batch holds whose text matches any
pattern, and writes them as extra read batches. On the
flood guide this turned up Walter White's main report, both Wells-Barnett pieces and the
Moton commission's first reports, all cut by the cap.

Links go to `/papers/<slug>/<date>?page=N&region=I`, which opens the viewer zoomed to the
article. `render_guide.py` finds the region from the cleaned headline, then the read pass's
quote, then the article's position in the OCR. Then:

```sh
python3 scripts/guides/render_guide.py guides/<slug>    # -> guide.json + guide.md
```

Then audit the links: flag entries whose region (and the two after it) never mention the
topic's key names, and look at those regions. Fix bad ones with a `region` override. **Check
every entry on the actual page before publishing**, because descriptions written from OCR
can be wrong.

### 6. Edit the prose (writing-editor skill)

Run the `writing-editor` skill over the prose you wrote: the intro, every period `context`,
and `about`. Leave the entry descriptions alone. Commit `selection.json` as a pre-editing
snapshot, then work through the four levels (document, paragraph, sentence, word). Present
each level's proposed changes, wait for approval, apply, re-render, and commit
(`Writing editor: Level N (...) complete`). Document-level work includes the section
headings in `topic.json` (consistent "Title, years" form, no event named in two headings).
When an edit adds a factual claim, check it against the entries before applying it. For
example, the proposed line about how critics reviewed the 1913 pageant had to be cut back
to what the one surviving review actually said.

### 7. Recall check and notes

Compare against the known items from the scholarship. Record in `notes.md` what was found
or missed and why (not in the archive, OCR, segmentation, query gap), plus the
counts at each stage and any changes to carry forward.

### 8. Publish (unlisted)

Register the guide in `src/handlers/guides.ts`. Guide pages are unlisted: noindex in the page
and the `X-Robots-Tag` header, no index page, no links, not in the sitemap. Deploy from a
clean worktree at HEAD, copying in only the guide files and guide-related source, so
uncommitted work elsewhere in `workers/` isn't shipped. The edge cache holds the old page for
up to an hour, so check a new deploy with `?v=N`.

## Helper scripts and the skill

The whole process is packaged as the project skill `topic-guide` (`.claude/skills/topic-guide/SKILL.md`).
Scripts it uses beyond the pipeline above:

| Script | Purpose |
|---|---|
| `scripts/guides/keyevent_batches.py` | Extra read batches for screened-in key-event items the capped read skipped |
| `scripts/guides/dump_core.py` | Print a period's read-pass core items for curation |
| `scripts/guides/audit_regions.py` | Flag guide links whose region misses the topic; list candidate regions |
| `scripts/guides/deploy_unlisted.sh` | Deploy guides from a clean worktree at HEAD (dry run by default) |
| `scripts/guides/scout/` | Topic scouting: Longleaf burst detection (`bursts.py`, `run_bursts.sl`), ranking by share of active papers (`rank_bursts.py`), and prominence-vs-attention scoring (`scout.py`) |

