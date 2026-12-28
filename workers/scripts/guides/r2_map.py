#!/usr/bin/env python3
"""
Build guides/r2_map.json: every R2 image prefix -> site paper slug.

Site slugs and R2 prefixes differ for some papers, and one paper can span several
prefixes over its run (the site's denver-star covers R2 denver-star/, statesman/ and
franklins-paper-the-statesman/). The Longleaf index and the front-page corpus use R2
prefixes, so candidates.py needs this map to build working site URLs. Each paper page
shows sample issues across its run; the image paths on it give its prefixes.

Usage:
    cd workers
    python3 scripts/guides/r2_map.py        # rerun when papers are added
"""

import json
import re
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

SITE = "https://dangerouspress.org"
OUT = Path(__file__).resolve().parents[2] / "guides" / "r2_map.json"


def get(url: str) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": "dangerouspress-guides/1.0"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read().decode("utf-8")


def prefixes(slug: str) -> set:
    found = set()
    body = get(f"{SITE}/papers/{slug}")
    found |= set(re.findall(r"pages\.dangerouspress\.org/([^/\"]+)/", body))
    # year pages show more issues; follow them for papers whose prefix changed over time
    for y in sorted(set(re.findall(rf'href="/papers/{re.escape(slug)}\?year=(\d{{4}})"', body))):
        found |= set(re.findall(r"pages\.dangerouspress\.org/([^/\"]+)/", get(f"{SITE}/papers/{slug}?year={y}")))
    return found


def main():
    slugs = sorted(set(re.findall(r'href="/papers/([\w-]+)"', get(f"{SITE}/papers"))))
    with ThreadPoolExecutor(6) as ex:
        results = dict(zip(slugs, ex.map(prefixes, slugs)))
    r2_to_site = {}
    for slug, prefs in results.items():
        for p in prefs:
            r2_to_site[p] = slug
    OUT.write_text(json.dumps(dict(sorted(r2_to_site.items())), indent=1))
    differ = {k: v for k, v in r2_to_site.items() if k != v}
    print(f"{len(slugs)} papers, {len(r2_to_site)} prefixes; differing: {differ}")


if __name__ == "__main__":
    main()
