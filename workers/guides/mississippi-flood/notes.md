# Mississippi Flood guide: build notes

Built 2026-10-10 as a test of the full documented workflow.

## Funnel

- **Recall:**
  - 21 FTS queries: 1,151 pages for 1927–28 and 1,576 including the 1929–30 aftermath.
  - Longleaf dense search: 677 chunks for 1927–28 and 1,781 for 1929–30. The aftermath hits were mostly noise.
  - Result: 4,029 candidate articles in 2,461 clusters.
- **Screen** (Sonnet, 10 batches): 546 core, 349 mention, 1,566 no. The aftermath was 23 core out of 1,170. I spot-checked the "no" items that still contain strong flood terms. They are mostly the 1928 Florida hurricane, Lon Chaney's *Thunder* and other films, Moton's 1930 Haiti commission, and 1930 benefits for floods in France and on the Wabash.
- **Read** (Sonnet, 23 batches):
  - 369 core items at the usual cap. Focus papers: the Afro-American (spring), the Defender (camps) and the Houston Informer (reports).
  - 105 campaign and aftermath items read at core *and* mention, cap 40.
  - 51 key-event items that the screen kept but the cap skipped.
  - Result: 342 core, 158 mention, 25 no.
- **Guide:** 95 entries, 19 papers. Six region overrides.

## The key-event pass mattered

The capped read missed Walter White's main NAACP report (Afro-American, June 4, 1927), both of Ida B. Wells-Barnett's Defender pieces (June 25 and July 16, 1927), the Moton commission's June reports, and the *Back-Water Blues* advertising. I found these with a regex over screened-in but unread items (Mounds Landing, Walter White, Wells-Barnett, Moton, Percy, blues titles, peonage, migration) and read them in three extra batches. **Do this before curation on every guide.**

## Gaps and cautions

- **Bessie Smith's "Back-Water Blues"** was recorded in February 1927 about an earlier flood. The guide only says the Defender *advertised* it as a flood blues, which is accurate.
- **Few first-hand reports from the Delta itself.** No Mississippi Black paper is in the corpus for 1927. Coverage comes from correspondents, the ANP, and refugees who reached the North.
- **The Crisis exposés** (January and February 1928) appear only as reports about them. The Crisis isn't in the archive.
- **Claude A. Barnett** sat on the Moton commission. Don't confuse him with the Barnetts in the Wells-Barnett guide.
