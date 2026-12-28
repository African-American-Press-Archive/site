# Emancipation at Fifty: build notes

Second topic guide, built 2026-10-10 with the pipeline from the Brownsville guide.

## Funnel

| Stage | Count |
|---|---|
| FTS page hits (16 queries 1911–16, plus 2 for 1917–30) | 3,089 pages |
| Embedding hits (front pages) | 816 articles |
| Article candidates | 6,928 |
| After tiers and reprint clustering | 3,127 clusters |
| Screen (Haiku, then Sonnet recheck of every "no" and every missing item) | 1,485 core / 1,345 mention / 297 no |
| Read (Sonnet, capped at 8 per paper × period) | 670 → 360 core, 105 at quality 3 |
| Guide | 61 entries, 19 papers |

## What went wrong, and the fixes now in the pipeline

- **Haiku dropped lines.** Six of 13 screen batches came back with 1–8 ids missing while
  reporting a full count. `check_out.py` now catches this.
- **Haiku's "no" labels were unreliable here.** In a spot check of one batch, 3 of 8 "no" items
  were clearly on topic. A Sonnet recheck of all 602 "no" and missing items restored about 150
  as core and 156 as mention. Use `check_out.py … --recheck-no` as a standard step.
- **A reader skimmed.** One Sonnet reader admitted it "skimmed texts and neighbors." Its
  output went to `work/rejected/`, the batch was rerun, and the rerun found five strong items
  where the skimmed version found one. The read prompt in the launch message now says
  "do not skim."
- **The per-paper cap hid the center of the story.** The New York Age's coverage of its own
  city's 1913 exposition ran to a dozen items in one period: the physicians' boycott, opening
  day's "return checks," the deficit, the Du Bois–Carr quarrel, and L. H. White's review of
  the pageant. The cap of 8 left most of it unread. I found it by checking what the screen
  had kept for the guide's key event, and read those items by hand. **After the read, check
  the key events for screened-but-unread items, and consider a higher cap for a paper's
  home-city coverage.**
- **Some articles sit inside longer reports.** The Kansas City Advocate's pageant paragraph is
  part of a conference roundup. `selection.json` entries can now set `"region": N` by hand.

## Coverage notes

- No 1925 Los Angeles staging of The Star of Ethiopia turned up. Only one item after 1917 was
  core, so the guide ends in 1916.
- The 1913 New York pageant had no fixed title in the press. "The Star of Ethiopia" appears from 1915 on.

## Second pass: aftermath, focus papers, Longleaf (same day)

- **Aftermath.** `fts_harvest.py --extension aftermath` reran all 16 queries for 1917–1930
  (+1,363 pages). Sonnet screened it with an aftermath rule: a pointed reference back to
  1913–16 is core, and routine Emancipation Days are not. In a thin aftermath period, the
  "mention" items are the memory signal, so the read covered core and mention
  (`batches.py … --relevance core,mention`). It found the 1925 Los Angeles Junior NAACP staging of
  The Star of Ethiopia at the Hollywood Bowl, which the first pass had missed entirely, plus
  1918 Wisconsin recriminations over the Chicago report, a 1921 letter asking Du Bois for
  another pageant, and Bishop Fallows's 1922 obituaries.
- **Focus papers.** A paper with at least 15% of a period's core items (and at least 16 items) gets 3× the
  cap. Here that meant the New York Age in 1913 and the Broad Ax in 1915. Their extra reads
  added the Broad Ax's itemized exposé of the Illinois commission's spending and Oscar
  DePriest's resignation as exposition business manager.
- **Longleaf.** 1,882 chunks from 51 papers (July index, 79 papers). After screening, they added
  only about 60 core items, nearly all from 1911–1916. In later years semantic search mostly
  returns generic race-progress pieces. Worth running, but keyword search did most of the work
  for a topic with distinctive vocabulary.
- **R2 prefixes.** One site paper can span several R2 prefixes (denver-star = denver-star/,
  statesman/, franklins-paper-the-statesman/). `scripts/guides/r2_map.py` now builds a shared
  `guides/r2_map.json`, and `candidates.py` tries each prefix in turn.
