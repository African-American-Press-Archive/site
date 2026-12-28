# What the live site has taught us

December 28, 2026. For the oni-next build. The tables are described in `README.md`.

## What readers use most

Cloudflare's figures for the 24 hours to 9 AM on December 28 are the best evidence available on the free plan. Most of the traffic is crawlers, so read them as rough.

- **Issue pages are the site.** They took about 58,000 of roughly 77,000 requests. Paper pages took about 3,000, search 1,300, the home page 450 and About 16. Date pages and guides had almost none; the guides are unlisted.
- **Few of those visits look like people.** The page viewer's script loaded about 850 times. The viewer asked for page text about 2,800 times, mostly in the Norfolk Journal and Guide, Cleveland Gazette, Baltimore Afro-American, Chicago Defender and Indianapolis Freeman.
- **People seem to arrive on an issue, not at the home page.** The issue page has to stand on its own: title, date, pages, source link, next and previous issue.

## What has caused trouble

- **Text in the database.** The first database reached 8.3 GB of a 10 GB limit, and long scans held up every search. Moving the text out in September cut it to 2.3 GB.
- **Common words.** A search for one very common word scores every match and is still slow. Test "church" and "Negro".
- **Crawlers.** Paper pages returned some 500 errors in the same 24 hours. The cause has not been looked into.
- **Scans that are not what they claim.** 2,263 pages are hidden: re-shoots, blanks, and pages of other papers or issues. The issue-by-issue review has covered 23 of 123 papers, so expect more hidden pages, notes and moved dates. Import these tables again rather than once.
- **One paper, several names.** The Broad Ax's images are under `broad-ax`. Denver Star is three titles in three folders, and its 399 source links before November 23, 1912 use the wrong LCCN; `issue-sources.csv` has corrected ones. Nine papers have more than one LCCN.
- **Page numbers.** `page_num` is scan order. File names differ from it on six pages, and the printed number differs on 215.
- **Wrong places.** The site puts the Pittsburg Plain Dealer in Pennsylvania (it is Kansas), the American Citizen in Topeka (Kansas City, Kansas) and the Wisconsin Weekly Blade in Milwaukee (Madison).

## What I would not carry over

- **Region numbers in links.** `?region=N` counts blocks in the old OCR. The guides depend on it, so their links need remaking against the new text, by word or by box.
- **Hidden text on issue pages.** Each issue page carries all its text for search engines. A visible reading text does that job better.
- **The admin addresses.** `/admin/ocr-index` and `/admin/ocr-run` can change the index. They had no login until December 28, 2026.
- **Slug as identifier.** Use one stable id per title, and keep the slug for addresses.

## Faults on the live site, left alone

- Four hidden Baltimore Afro-American pages are still in the search index: February 18, 1905, page 15, and April 28, 1906, pages 10, 11 and 14.
- `archive.dangerouspress.org` still serves the old site. The redirect is in the code, but the DNS record points to GitHub Pages.
- Every page asks for `/favicon.svg`, which does not exist.
