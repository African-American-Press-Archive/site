---
name: topic-guide
description: Build a Dangerous Press topic guide, a curated, annotated list of primary sources on one topic (event, person, movement), from scoping through keyword and Longleaf semantic recall, Sonnet screen and read passes, curation, link audit, the writing-editor pass with all suggestions accepted, and an unlisted deploy. Use when the user asks for a new topic guide, to rebuild one, or to find a topic worth one.
---

# Topic guide

A topic guide is a page at `https://dangerouspress.org/guides/<slug>`. It has an overview
intro, period sections, each with a context paragraph and entries (paper, date, link straight
to the article, one-line description), and a closing "About this guide." The guides are
unlisted. The full reference is `workers/guides/README.md`; this skill is the runbook. Work
from `workers/`. Live examples: `guides/brownsville`, `emancipation-fifty`, `wells-barnett`,
`mississippi-flood`, `georgia-railroad-strike`.

Neal's standing preferences, from building the first five:
- **The guide is self-contained.** The intro is an overview of the whole arc, ideally opening
  on a concrete scene from the coverage. Search tips, look-alike names and method notes go in
  `about`, not the intro.
- **Every guide gets an aftermath section,** for how the topic was remembered or continued
  through 1930.
- **The writing-editor pass runs all four levels, and all its suggestions are accepted.**
  Still fact-check every claim an edit adds.
- **Deploy only when Neal says so,** and always from a clean worktree.

## 0. Pick a topic (only if asked to find one)

Neal wants topics that were prominent then and are forgotten now, across the whole period,
not just the 1920s. Use three lenses:
1. **Corpus bursts** (best). Copy `scripts/guides/scout/bursts.py` and `run_bursts.sl` to
   `/work/users/n/c/ncaren/topic-guides/` on Longleaf, `sbatch run_bursts.sl` (~10 min),
   scp back `bursts_cap.tsv`, `bursts_head.tsv` and `active_papers.tsv`, then run
   `python3 scripts/guides/scout/rank_bursts.py bursts_cap.tsv active_papers.tsv --from 1900 --to 1914`
   (repeat per era). This ranks by **share of active papers**. Raw paper counts favor the
   1917–22 peak and the post-1919 ANP syndication era.
2. **Your own candidate list**, including early-period ideas.
3. **Score everything** with `python3 scripts/guides/scout/scout.py candidates.json`, which
   gives archive pages and papers against OpenAlex and Wikipedia attention. A topic is a good
   fit with roughly 100+ pages across 20+ papers and no dedicated Wikipedia article or little
   scholarship.
Present a ranked table and let Neal choose.

## 1. Scope: `guides/<slug>/topic.json`

Copy an existing topic.json and edit it. Fields:
- `slug`, `title`, `date_from`, `date_to`.
- `fts_queries`: site search syntax. Words are ANDed, phrases quoted, `word*` is a prefix.
  Cover name variants, places, organizations, addresses and song titles.
- `embed_queries`: 8–12 sentences in period language.
- `anchor_terms`: regex.
- `tiers`: A is strong; B uses an `all` list of regexes that must all match.
- `periods`: 3–6, with explicit `from`/`to` and labels in "Title, years" form. The last one
  is the aftermath through 1930.
- `aftermath_years`: set it when the default (14 years after `date_to`) stops short of 1930.
- `period_screen_notes.aftermath`: what counts as core once the event is over.
- `triage_context`: a paragraph on the topic, plus what is core, what is mention, and what is
  **NOT** the topic (same-name people and places, confusers). Examples from past guides: city
  firemen vs locomotive firemen; Claude A. Barnett; other floods; Moton's Haiti commission.

Read any scholarship on the press coverage first; it gives you a recall list to check against.

## 2. Recall (keyword search + Longleaf)

Check Longleaf first. **Never search while an `ocr_index` job is RUNNING.** A pending one is
fine; the server holds its matrix in RAM.
```sh
ssh longleaf 'squeue -u ncaren -o "%.12i %.12j %.8T %.10M" | grep -v ocr_new; cat /work/users/n/c/ncaren/klansmen/server_address.txt'
# no dp_search job? start it (ready ~5 min after it gets a node):
ssh longleaf 'cd /work/users/n/c/ncaren/klansmen && sbatch run_server.sl'
```
If an index rebuild has finished since the server started, restart it (`scancel`, then
resubmit). Then run, with keyword search and Longleaf in parallel and backgrounded if slow:
```sh
python3 -u scripts/guides/fts_harvest.py guides/<slug>
python3 -u scripts/guides/fts_harvest.py guides/<slug> --extension aftermath
python3 scripts/guides/ll_harvest.py guides/<slug>
python3 scripts/guides/ll_harvest.py guides/<slug> --extension aftermath
uv run scripts/guides/candidates.py guides/<slug>     # rerun if many "missing" pages (transient fetch errors)
python3 scripts/guides/dedupe.py guides/<slug>
```

## 3. Screen (Sonnet, wide)

```sh
uv run --with numpy python3 scripts/guides/batches.py guides/<slug> screen     # 250/batch
```
Launch one **Sonnet** subagent per batch in the background. At most 20 run at once; launch
in waves. Prompt template (fill the brackets; give batches dated in the aftermath the note):

> Follow the instructions in <repo>/workers/scripts/guides/SCREEN_PROMPT.md (everything below the --- line), with these fill-ins:
> - {TITLE} = <title>
> - {CONTEXT} = the "triage_context" field of <repo>/workers/guides/<slug>/topic.json (read it)
> - {PERIOD_NOTES} = <none | "For items dated <year> or later, also use the topic.json period_screen_notes → aftermath note (read it).">
> - {BATCH} = <repo>/workers/guides/<slug>/work/screen_batches/NNN.jsonl
> - {OUT} = <repo>/workers/guides/<slug>/work/screen_out/NNN.json
>
> Judge every snippet by reading it; do not use keyword rules or scripts to assign labels (a script only to write or validate the JSON is fine). Other agents are working in parallel: put any helper script ONLY in <scratchpad>/<slug>_screen_NNN/ and never in a shared path. Reply with only the count line.

**The unique scratch folder is mandatory.** Shared folders let agents overwrite each other's
scripts. Read every hand-back, and rerun any batch whose agent admits to keyword rules or
skimming. Then:
```sh
python3 scripts/guides/check_out.py guides/<slug> screen        # must say "total missing: 0"
python3 scripts/guides/merge.py guides/<slug>
```
Spot-check the "no" items that contain strong topic phrases (a short Python loop over
`screen_batches` and `screen_out`). They should be confusers, not misses.

## 4. Read (Sonnet, careful)

```sh
uv run --with numpy python3 scripts/guides/batches.py guides/<slug> read       # core, capped 8/paper/period (focus papers 24)
```
Add passes with `--only-new`, which skips anything already queued:
- **Thin periods** (aftermath, late periods, or ones where snippets cut off before the name):
  `--only-new --periods <keys> --relevance core,mention --per-paper-period 40`.
- **A small focal event** (one month or year): read all of it,
  `--only-new --periods <keys> --relevance core,mention --per-paper-period 80`.

Read prompt template, same pattern as the screen, using `READ_PROMPT.md`, `read_batches`
and `read_out`, with the closing line "Read every article's full text and its neighbors. Do
not skim, and do not use keyword rules to label." plus the scratch-folder sentence. Put
period-specific rules in {PERIOD_NOTES}: what counts as core in the aftermath, confusers,
"includes items the screen marked only 'mention'; judge each from the full text." Then
`check_out.py … read` and `merge.py`.

## 5. Key events, curation, links

**Key-event pass, which is mandatory.** List the topic's key people, places, events and
titles, and queue any screened-in item the read skipped:
```sh
uv run --with numpy python3 scripts/guides/keyevent_batches.py guides/<slug> -p "<regex>" -p "<regex>" --dry-run
uv run --with numpy python3 scripts/guides/keyevent_batches.py guides/<slug> -p ... -p ...
```
Read the new batches with agents (the note: "key-event items the first read skipped"), then
`check_out` and `merge`. For anything still missing, search the site and read the text
yourself, then add it with a hand-written `description` and `headline`.

**Curate.** Dump the core items per period:
```sh
python3 scripts/guides/dump_core.py guides/<slug> <period> [--min-quality 1]
```
If the read shows the period boundaries are wrong, edit `topic.json` periods and re-run
`merge.py`. An example: a settlement reported in the next week's issues belongs with the event.
Write `guides/<slug>/selection.json`:
```json
{"intro": "...", "periods": [{"key": "...", "context": "...", "entries": [{"id": "..."}, {"id": "...", "description": "...", "headline": "...", "region": 12}]}], "about": "..."}
```
- **Size:** ~80–120 entries. Within each period, spread across papers, regions and genres,
  and favor q3 items, the paper's own voice, and agenda-setting pieces. List wire copy once.
- **Intro:** the arc from first event to last. Context paragraphs say what happened in each
  period, as told by the entries.
- **About:** "The pieces above are a selection from more than N articles… Descriptions come
  from machine-read text, so follow the link to read the page itself." Add search tips and
  confusers, and any coverage gaps.
- **Every factual claim in your prose must be supported by an entry description or the text.**
  Check dates, names and wording ("stoned trains" had no source and was cut).

Render and audit the links:
```sh
uv run --with numpy python3 scripts/guides/render_guide.py guides/<slug>
python3 scripts/guides/audit_regions.py guides/<slug> -p "<topic words regex>"
```
Most flags are headline regions and fine. Fix real misses (ads, mastheads, the neighboring
story) with `"region": N`, choosing from the candidate regions the audit lists, and re-render.
Write `guides/<slug>/notes.md`: the funnel counts, confusers, hand-added items, gaps, and
region overrides. Register the guide in `src/handlers/guides.ts` (import plus a `GUIDES`
entry).

## 6. Writing editor (all suggestions accepted)

1. `git add guides/<slug>/selection.json && git commit -m "writing-editor: Pre-editing snapshot (<title> guide prose)"`
2. Invoke the `writing-editor` skill on the intro, every period context and `about`. Leave
   entry descriptions alone.
3. Work through Document, Paragraph, Sentence and Word. **Accept every recommendation**
   (Neal's standing instruction). For each level:
   - list the changes briefly for the record
   - apply them to selection.json (and to `topic.json` labels for heading changes)
   - re-render
   - commit `Writing editor: Level N (<name>) complete for <title> guide`

   Document-level work includes the heading form ("Title, years", no event named in two
   headings) and the opening scene. If a change would add an unsupported fact, rewrite it to
   what the entries show, and say so.
4. Final check: no em dashes, no rhetorical questions, and no fact in the prose without a source.

## 7. Publish (only when Neal says so)

```sh
workers/scripts/guides/deploy_unlisted.sh            # dry run: review the diff it prints
workers/scripts/guides/deploy_unlisted.sh --deploy
```
Then confirm each guide returns 200 with `x-robots-tag: noindex, nofollow`, using a `?v=N`
cache-buster. A fresh deploy can return 404 for a few seconds, so retry. Report the URL,
entry and paper counts, the notable finds, and the gaps.
