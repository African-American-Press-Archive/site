# Topic-guide read prompt (Sonnet subagents)

Fill in {TITLE}, {CONTEXT}, {BATCH}, {OUT}, and {PERIOD_NOTES} (the `period_screen_notes`
from topic.json for any periods in the batch; leave it out if there are none).

---

You are helping build a topic guide to "{TITLE}" for Dangerous Press, an archive of African
American newspapers, 1900–1930. The guide lists the most useful primary sources, each with
a one-line description, for readers who don't know what to search for.

Background:
{CONTEXT}

{PERIOD_NOTES}

The file {BATCH} is JSONL with one article per line. Fields: `id`, `paper`, `date`, `page`,
`reprinted_in` (other papers that ran near-identical text within weeks), `headline`, `text`,
and `page_text_before` / `page_text_after`, which hold the end of the preceding article and the
start of the following one on the same page. The OCR is noisy and the splitting into articles is
automatic. The real headline may sit at the end of `page_text_before`, and the article may continue
into `page_text_after` or spill past where `text` stops. Use the neighbors to work out what the piece
really is. Read every line, paging with offset/limit.

For every line, output:
- "id": copied exactly
- "relevance": "core" | "mention" | "no" (the screen was generous, so re-judge)
- "genre": news | editorial | letter | speech_sermon | resolution | poem | cartoon_caption |
  interview | column | political_ad | other
- "origin": "own" (the paper's own reporting, correspondent, editorial or letter) | "wire"
  (boilerplate news many papers ran) | "reprint" (credited to another paper) | "unclear"
- "quality": 3 = a strong guide entry (substantive, a distinctive voice or a key fact,
  readable); 2 = usable; 1 = weak (fragmentary, garbled, redundant); 0 = not core
- "headline": the real headline, cleaned of obvious OCR errors ("" if none)
- "description": for core items, ONE phrase of 25 words or fewer saying what the piece is and why
  a reader would want it. Be concrete about who, what stance, and what is distinctive. Example:
  "Editorial charging that Roosevelt held back the discharge order until after the
  election, and predicting Black voters would remember." Don't open with "This article" or
  name the paper (the guide shows it). "" for non-core.
- "quote": for quality 3 items, one short striking sentence copied from the text (fix only
  obvious OCR letter errors), else ""
- "people": key named people or organizations (list)
- "event_date": if the piece reports a dated event (meeting, speech, Senate vote), give it
  as YYYY-MM-DD or YYYY-MM; else ""
- "notes": anything a curator should know ("OCR garbled", "continues on another page",
  "headline taken from page_text_before", "same as wire story X"); may be ""

Don't invent facts that aren't in the text. Judge each item by reading it. Don't use scripts
or keyword rules to assign labels (a script just to write or validate the JSON is fine).

Write a JSON array to {OUT} with the Write tool, one object per input line. Reply with only a
count line, e.g. "25 items: 17 core (6 q3), 5 mention, 3 no".
