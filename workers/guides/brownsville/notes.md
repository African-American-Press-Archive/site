# Brownsville guide: build notes

First topic guide, built 2026-10-10. These notes record what happened at each stage so the
next topic can start from a better place.

## Funnel

| Stage | Count |
|---|---|
| FTS page hits (12 queries, Aug 1906–1912) | 5,282 pages, 73% inside pages |
| Embedding hits (10 queries × top 150, front pages) | 1,106 articles; 673 never say "Brownsville" |
| Article candidates from current OCR | 9,998 |
| After tier filter | 7,628 (A 4,035 · B 1,193 · C 1,969 · E 431) |
| After reprint clustering | 6,029 clusters (5,359 singletons) |
| Screen: core / mention / no | 2,579 / 2,086 / 1,364 |
| Read (capped at 8 per paper × period) | 724 → 630 core, 257 at quality 3 |
| Guide | 84 entries, 24 papers |

Agent cost: 25 screen agents (~130K tokens each, ~1.5 min) plus 30 read agents
(~70K tokens each, ~1 min). The work runs in waves because only 20 subagents can run at once.

## Recall check against Wynne (Phylon 1972)

| Cited item | Result |
|---|---|
| Richmond Planet, Nov. 10, 1906 | found ("Mr. Roosevelt's Blunder"), in guide |
| Richmond Planet, Nov. 17, 1906 | found (several pieces) |
| Richmond Planet, Dec. 29, 1906 | found, in guide |
| Atlanta Independent, Nov. 17, 1906 | found ("The Injustice to the Colored Troops," "Our Duty Is Plain"), in guide |
| Atlanta Independent, Dec. 1, 1906 | found |
| Atlanta Independent, Jan. 12, 1907 | page hit, but no article on the page passed the anchor regex (segmentation/OCR) |
| Atlanta Independent, Jan. 19 / Feb. 9 / July 6, 1907 | found; screened as mention or core |
| Baltimore Afro-American Ledger, Nov. 1906 | issues are in the archive (`baltimore-afro-american`) but **not OCR'd**, so invisible to search |
| Colored American Magazine, Crisis | magazines, not in archive |

## OCR gap: Baltimore Afro-American, 1906–08

Page images exist but there is no OCR JSON for most issues in the peak years: 1906 13 of 21
missing, 1907 46 of 47, 1908 30 of 52. 1909–1912 are complete. That's 89 issues of a major
paper (the "Afro-American Ledger" Wynne cites), and this guide can't see them. After they're
OCR'd, rerun `fts_harvest.py` → `candidates.py` → `dedupe.py` → `batches.py … --only-new`
for both passes → `merge.py`, then revisit the discharge and Senate sections.

## Problems and fixes

- **Site slug ≠ R2 prefix.** `chicago-broad-ax` lives at R2 `broad-ax/`, and `denver-star` at
  `franklins-paper-the-statesman/`. The front-page corpus uses the R2 names. The first run
  silently dropped 316 pages of FTS hits from these two papers. `candidates.py` now reads each
  paper's R2 prefix off a live issue page (`work/slugs.json`) and always uses site slugs in ids and URLs.
  Worth checking whether other tools assume slug == R2 prefix.
- **Segmentation splits articles.** Readers often reported that one editorial came out as two
  to five adjacent "articles" (Broad Ax, Sedalia, Denver Star). Including neighboring page
  text in the read batch let the agents notice. Only the best fragment went into the guide.
- **Re-clustering moves labels.** Adding candidates changed some cluster representatives.
  `merge.py` now re-keys labels through cluster membership.
- **The screen is generous by design.** 43% of clusters came out core. The read pass agreed on
  87% of what it saw (630 of 724).
- **Haiku sometimes cheats.** On one 1913–30 batch, a Haiku screener reported that it had
  labeled "using pattern matching on keyword indicators." A Sonnet redo of that batch gave
  37 core / 5 mention / 208 no; Haiku had kept 77 of Sonnet's "no" items as core or mention.
  **Read every agent's hand-back. Any that mentions keywords, patterns or heuristics gets rerun.**
  The bad output is kept in `work/rejected/`.
- **Haiku vs. Sonnet screen** (same 250 snippets): 83% agreement. Haiku kept 130 of Sonnet's
  132 core items as core or mention. Haiku is fine for screening if both core and mention go forward.

## Extension: 1913–1930 (memory)

Added after the first draft, without redoing anything: an `extensions` block in `topic.json`
(its own dates and queries), `fts_harvest.py --extension legacy`, then the usual incremental
steps with `--only-new` and `batches.py … read --periods legacy --per-paper-period 40`. The
period's screen and read prompts got `period_screen_notes`, because in a memory period a brief,
pointed invocation is the thing being looked for, so the "mention" standard has to loosen.
Counts: +3,072 pages → 1,245 clusters → screen 212 core / 134 mention → read 200.

## Next time

- Write `triage_context` and the periods before running anything. They drove both agent passes well.
- Run the screen on Haiku and keep the read on Sonnet.
- The per-paper cap of 8 was about right. The Cleveland Gazette and Broad Ax would otherwise dominate.
- Before publishing, check each entry on the page image. Descriptions come from OCR via Sonnet,
  and a sample of five checked against the OCR text held up.
- An all-pages embedding index (the bigger one on Longleaf) would replace the front-page-only
  embedding recall. It hasn't been located or wired in yet.
