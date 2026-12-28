"""Score candidate topics: prominence in the archive then vs. attention today.

Input: a JSON list of {"name", "q" (site search syntax), "y0", "y1", "scholar" (phrase for
OpenAlex/Wikipedia)}. For each: pages and distinct papers in the archive's keyword search
(capped at 1,200 pages), peak years, OpenAlex work count and Wikipedia hits for the phrase.
Usage: python3 scout.py candidates.json
Read the numbers with judgment: common names inflate archive counts, generic phrases inflate
OpenAlex. A dedicated Wikipedia article is the clearest sign of present-day attention."""
import json, re, sys, time, urllib.parse, urllib.request, collections, html
UA = {"User-Agent": "dangerouspress-guides/1.0 (topic scouting)"}
def get(url, tries=3):
    for i in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
                return r.read().decode("utf-8")
        except Exception as e:
            time.sleep(2 * (i + 1))
    return ""
CARD = re.compile(r'href="/papers/([\w-]+)/(\d{4}-\d{2}-\d{2})\?page=(\d+)')
def archive(q, y0, y1, maxpages=60):
    hits = set()
    for page in range(1, maxpages + 1):
        body = get("https://dangerouspress.org/search?" + urllib.parse.urlencode({"q": q, "from": y0, "to": y1, "sort": "date-asc", "page": page}))
        cards = set(CARD.findall(body))
        if not cards: break
        hits |= cards
        time.sleep(0.25)
    papers = {h[0] for h in hits}
    years = collections.Counter(h[1][:4] for h in hits)
    return len(hits), len(papers), years.most_common(3)
def openalex(phrase):
    d = get("https://api.openalex.org/works?" + urllib.parse.urlencode({"search": f'"{phrase}"', "per-page": 1, "mailto": ""}))
    try: return json.loads(d)["meta"]["count"]
    except Exception: return None
def wiki(phrase):
    d = get("https://en.wikipedia.org/w/api.php?" + urllib.parse.urlencode({"action": "query", "list": "search", "srsearch": f'"{phrase}"', "srlimit": 3, "format": "json"}))
    try:
        j = json.loads(d)["query"]; return j["searchinfo"]["totalhits"], [x["title"] for x in j["search"]]
    except Exception: return None, []
C = json.load(open(sys.argv[1]))
for c in C:
    n, p, yrs = archive(c["q"], c["y0"], c["y1"])
    oa = openalex(c["scholar"]); wh, wt = wiki(c["scholar"])
    print(json.dumps({"name": c["name"], "pages": n, "papers": p, "peak": yrs, "openalex": oa, "wiki_hits": wh, "wiki_top": wt}), flush=True)
