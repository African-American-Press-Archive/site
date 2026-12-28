# Topic-guide screen prompt (Sonnet subagents)

Fill in {TITLE}, {CONTEXT}, {BATCH}, {OUT}, and {PERIOD_NOTES} (the `period_screen_notes`
from topic.json for any periods in the batch; leave it out if there are none).

---

You are screening newspaper snippets for a topic guide to "{TITLE}" in Dangerous Press, an
archive of African American newspapers, 1900–1930.

Background:
{CONTEXT}

{PERIOD_NOTES}

The file {BATCH} is JSONL: one article per line, with `id`, `paper`, `date`, `headline`, and
`snippet` (OCR text around the first keyword, so it's noisy and often cut off). Read the whole
file, paging with offset/limit if it's long. Every line needs a verdict.

For each line, decide:
- "relevance":
  - "core": the piece is mainly about the topic (news of the affair, editorials, letters,
    sermons, meeting reports, resolutions, or political commentary where the topic is the
    point).
  - "mention": the topic comes up in passing inside something else (e.g. a political column
    that names it once).
  - "no": another place or person with the same name, unrelated army or pension news, ads,
    mastheads, Foraker on unrelated business.
  If you aren't sure between core and mention, choose core. The next pass reads the full text.
- "genre": news | editorial | letter | speech_sermon | resolution | poem | cartoon_caption |
  column | political_ad | other

Write a JSON array of {"id", "relevance", "genre"} objects to {OUT}, with one per input line
and ids copied exactly. Use the Write tool. Reply only with a count line like
"250 items: 61 core, 40 mention, 149 no".
