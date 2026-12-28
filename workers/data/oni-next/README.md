# Tables for oni-next

Exported December 28, 2026, with read-only queries on the live database. Nothing on the live site was changed. Keys are `slug` and `date` (YYYY-MM-DD). `NOTES.md` is the one-page summary.

| File | Rows | What it holds |
|---|---|---|
| `titles.csv` | 123 | Name, city, state, LCCN, dates, image folders. `live_site_location` is what the site shows now. `other_lccns` lists earlier or later titles in the same run. A paper with no LCCN gets a local id, `dp_` plus its slug with underscores (`dp_washington_daily_american`), which can't be mistaken for a real LCCN |
| `issues.csv` | 35,398 | Every issue, its count of shown pages, and its address |
| `hidden-pages.csv` | 2,263 | Pages hidden from readers and search. Match on `image_path`. `reason` is filled in where the page is not a plain duplicate. `duplicate_of_image_path` is a hint only, and is unreliable for California Eagle |
| `printed-page-numbers.csv` | 594 | Pages with a recorded printed number. `differs` = 1 on the 215 where it is not the scan's number |
| `issue-notes.csv` | 94 | Notes shown to readers |
| `missing-pages.csv` | 87 | Printed pages not filmed. `?` means one more page, number unknown. The other two rows in `../issue-pages.csv` record printed numbers only |
| `issue-redirects.csv` | 2 | Issues moved to a corrected date |
| `issue-sources.csv` | 18,492 | Link to each issue at its archive. Use `corrected_url` where it is filled in (Denver Star before November 23, 1912). Denver Star links from then into 1913 may need `sn91052312`; the changeover date was not checked |
| `paper-sources.csv` | 123 | Credit line for each paper, as HTML. 14 papers have none; `scripts/set-sources.py` says papers from private databases get neither credit nor links |
| `addresses.csv` | 32 | Every kind of public address, with an example tested on December 28 |
