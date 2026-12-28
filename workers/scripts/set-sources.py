#!/usr/bin/env python3
"""
Set image-source credits for papers and per-issue links to the original scans.

This script owns papers.image_source and issues.source_url. Paper credits render on
the paper page ("Digitized pages provided by X."); issue links render on the issue
page ("View this issue at X"). Papers from private databases get neither.

Sources are documented in dangerouspress-ingest/docs/PAPER_SOURCES.md. Note that
the ingest's loc_downloads/ directory also holds state-library scans, so an LCCN
alone does not mean the pages came from the Library of Congress.

Usage:
    cd workers
    python3 scripts/set-sources.py --remote
    python3 scripts/set-sources.py --remote --dry-run
"""

import argparse
import os
import subprocess
import sys
import tempfile

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
WORKERS_DIR = os.path.abspath(os.path.join(SCRIPT_DIR, ".."))
DB_NAME = "dangerouspress-db-v2"

LOC_CREDIT = '<a href="https://www.loc.gov/item/{lccn}/">Library of Congress, Chronicling America</a>'
LOC_ISSUE = "https://www.loc.gov/resource/{lccn}/{{date}}/ed-1/"

# slug -> LCCN for papers whose pages all come from Chronicling America
LOC_PAPERS = {
    'wisconsin-weekly-blade': 'sn84025842',
    'phoenix-tribune': 'sn96060881',
    'denver-star': 'sn84025887',
    'omaha-monitor': '00225879',
    'nashville-globe': 'sn86064259',
    'wichita-searchlight': 'sn85032585',
    'chicago-broad-ax': 'sn84024055',
    'chicago-whip': 'sn86056950',
    'cleveland-gazette': 'sn83035387',
    'colorado-statesman': 'sn83025514',
    'indianapolis-freeman': 'sn82016211',
    'kansas-city-sun': 'sn90061556',
    'springfield-forum': 'sn86086415',
    'st-paul-appeal': 'sn83016810',
    'tulsa-star': 'sn86064118',
    'washington-tribune': 'sn87062236',
    'twin-city-star': 'sn90060427',
    'montana-plaindealer': 'sn84036199',
    'metropolis-weekly-gazette': 'sn89080007',
    'muskogee-cimeter': 'sn83025060',
    'portland-new-age': 'sn83025107',
    'seattle-caytons-weekly': 'sn87093353',
    'gary-american': 'sn86058053',
    'seattle-republican': 'sn84025811',
    'pioneer-press': 'sn83025146',
    'advocate': 'sn85059812',
    'american-citizen': 'sn85032031',
    'mcdowell-times': 'sn86092050',
    'sedalia-weekly-conservator': 'sn89067598',
    'colored-american': 'sn83027091',
    'st-louis-palladium': 'sn84020235',
    'rising-son': 'sn83025494',
    'professional-world': 'sn89066321',
    'northwestern-bulletin': 'sn90060931',
    'sedalia-times': 'sn84020293',
    'st-paul-echo': 'sn90059272',
    'northwestern-bulletin-appeal': 'sn90060932',
    'arizona-gleam': 'sn95060626',
    'indianapolis-recorder': 'sn84025902',
    'afro-american-advance': 'sn86058061',
    'american-baptist': 'sn93062854',
    'new-age-butte': 'sn84036148',
    'oakland-sunshine': 'sn84025837',
    'southern-indicator': 'sn83025803',
    'afro-american-courier': 'sn88067171',
    'palladium': 'sn84020234',
    'national-forum': 'sn82015056',
    'hot-springs-echo': 'sn89051273',
    'commonwealth': 'sn83027090',
    'lexington-standard': 'sn83025729',
    'twin-city-herald': 'sn90060227',
    'wisconsin-weekly-advocate': 'sn84025861',
    'dayton-forum': 'sn84024234',
    'state-ledger': 'sn85067106',
    'voice-of-the-people': 'sn89065000',
    # 2026-10 acquisitions
    'peoples-recorder': 'sn83025797',
    'lexington-weekly-news': 'sn86069070',
    'gary-colored-american': 'sn86058052',
    'arizona-times': 'sn00060009',
    'st-paul-negro-world': 'sn86058057',
    'colored-citizen-topeka': 'sn85067023',
    'daily-american-citizen': 'sn85066912',
    'wisconsin-enterprise-blade': 'sn84025843',
    'oklahoma-city-guide': 'sn83025110',
}

GATEWAY_CREDIT = '<a href="https://gateway.okhistory.org/">Gateway to Oklahoma History</a>, Oklahoma Historical Society'
HOWARD_CREDIT = '<a href="https://dh.howard.edu/{coll}/">Digital Howard, Howard University Black Press Archives</a>'
GNA_CREDIT = '<a href="https://news.google.com/newspapers?nid={nid}">Google News Archive</a>'

# Everything else, as (slug, credit HTML, [(issue URL template, first date, last date)]).
# {date} in a template is the issue date; None bounds are open-ended.
OTHER_PAPERS = [
    # Iowa Bystander changed titles (and LCCNs) on 1916-01-21
    ('iowa-bystander', LOC_CREDIT.format(lccn='sn83025186'), [
        (LOC_ISSUE.format(lccn='sn83025186'), None, '1916-01-14'),
        (LOC_ISSUE.format(lccn='sn85049804'), '1916-01-21', None),
    ]),
    ('athens-republique',
     '<a href="https://gahistoricnewspapers.galileo.usg.edu/lccn/2012233098/issues/">Digital Library of Georgia</a>',
     [('https://gahistoricnewspapers.galileo.usg.edu/lccn/2012233098/{date}/ed-1/', None, None)]),
    ('raleigh-independent',
     '<a href="https://newspapers.digitalnc.org/lccn/sn92072995/">DigitalNC</a>',
     [('https://newspapers.digitalnc.org/lccn/sn92072995/{date}/ed-1/', None, None)]),
    # 1911-1916 issues come from a private database
    ('richmond-planet',
     '<a href="https://virginiachronicle.com/">Library of Virginia, Virginia Chronicle</a> (1900–1910, 1917–1930)',
     []),
    ('houston-informer', '<a href="https://texashistory.unt.edu/">Portal to Texas History</a>, University of North Texas Libraries', []),
    ('dallas-express', '<a href="https://texashistory.unt.edu/">Portal to Texas History</a>, University of North Texas Libraries', []),
    ('western-outlook', '<a href="https://texashistory.unt.edu/">Portal to Texas History</a>, University of North Texas Libraries', []),
    ('california-eagle', '<a href="https://archive.org/details/caleagle">Internet Archive</a>', []),
    ('st-louis-argus', '<a href="https://archive.org/details/stlouisargus">Internet Archive</a>', []),
    # 2026-10 acquisitions
    ('cleveland-advocate', HOWARD_CREDIT.format(coll='cleveland_advocate1915'), []),
    ('pittsburgh-plain-dealer', HOWARD_CREDIT.format(coll='pittsburgh_plain_dealer1899'), []),
    ('washington-daily-american', HOWARD_CREDIT.format(coll='washington_dailyamerican1924'), []),
    ('atlanta-independent', GNA_CREDIT.format(nid='0KrOiVmbFBYC') + ' and '
     + HOWARD_CREDIT.format(coll='atl_independent1915'), []),
    # 1910-1930 issues come from a private database
    ('baltimore-afro-american', GNA_CREDIT.format(nid='UBnQDr5gPskC') + ' (1902–1904)', []),
    ('colored-citizen-pensacola', '<a href="https://palmm.isle.flvc.org/">PALMM (Florida Virtual Campus)</a>', []),
    ('black-dispatch', GATEWAY_CREDIT, []),
    ('ohio-state-monitor', '<a href="https://ohiomemory.org/digital/collection/p16007coll28/search">Ohio Memory</a>, Ohio History Connection', []),
    ('seattle-enterprise', '<a href="https://washingtondigitalnewspapers.org/">Washington Digital Newspapers</a>, Washington State Library', []),
    ('oklahoma-guide', GATEWAY_CREDIT, []),
    ('clearview-patriarch', GATEWAY_CREDIT, []),
    ('oklahoma-safeguard', GATEWAY_CREDIT, []),
    ('western-world', GATEWAY_CREDIT, []),
    ('peoples-elevator', GATEWAY_CREDIT, []),
    ('paden-press', GATEWAY_CREDIT, []),
    ('wagoner-echo', GATEWAY_CREDIT, []),
    ('weekly-progress', GATEWAY_CREDIT, []),
    ('wewoka-and-lima-courier', GATEWAY_CREDIT, []),
    ('garvin-pioneer', GATEWAY_CREDIT, []),
    ('lincoln-tribune', GATEWAY_CREDIT, []),
    ('clarksville-echo', GATEWAY_CREDIT, []),
    ('tulsa-weekly-planet', GATEWAY_CREDIT, []),
    ('bookertee-searchlight', GATEWAY_CREDIT, []),
    ('paden-times', GATEWAY_CREDIT, []),
    ('oklahoma-tribune', GATEWAY_CREDIT, []),
    ('beacon-oklahoma', GATEWAY_CREDIT, []),
    ('muskogee-lantern', GATEWAY_CREDIT, []),
    ('tulsa-guide', GATEWAY_CREDIT, []),
    ('oklahoma-sun', GATEWAY_CREDIT, []),
    ('boley-progress', GATEWAY_CREDIT, []),
    ('palmetto-leader', '<a href="https://historicnewspapers.sc.edu/lccn/sn93067919/">Historic South Carolina Newspapers</a>, University of South Carolina Libraries',
     [('https://historicnewspapers.sc.edu/lccn/sn93067919/{date}/ed-1/', None, None)]),
    ('twin-city-guardian', '<a href="https://newspapers.mnhs.org/">Minnesota Digital Newspaper Hub</a>, Minnesota Historical Society', []),
    ('national-advocate', '<a href="https://newspapers.mnhs.org/">Minnesota Digital Newspaper Hub</a>, Minnesota Historical Society', []),
    ('minnesota-messenger', '<a href="https://newspapers.mnhs.org/">Minnesota Digital Newspaper Hub</a>, Minnesota Historical Society', []),
    ('northwestern-vine', '<a href="https://newspapers.mnhs.org/">Minnesota Digital Newspaper Hub</a>, Minnesota Historical Society', []),
    # Louisville item ids use undashed dates (ulua_leader_19171110), which the {date} template can't express
    ('louisville-leader', '<a href="https://digital.library.louisville.edu/">University of Louisville Libraries Digital Collections</a>', []),
    ('liberator-los-angeles', '<a href="https://archive.org/details/cl_000001">Internet Archive</a>', []),
]


def escape_sql(s):
    if s is None:
        return "NULL"
    return "'" + s.replace("'", "''") + "'"


def build_statements():
    papers = [
        (slug, LOC_CREDIT.format(lccn=lccn), [(LOC_ISSUE.format(lccn=lccn), None, None)])
        for slug, lccn in LOC_PAPERS.items()
    ] + OTHER_PAPERS

    # Reset first so papers dropped from these lists lose stale credits
    stmts = ["UPDATE papers SET image_source = NULL;", "UPDATE issues SET source_url = NULL;"]
    for slug, credit, links in papers:
        stmts.append(f"UPDATE papers SET image_source = {escape_sql(credit)} WHERE slug = {escape_sql(slug)};")
        for template, first, last in links:
            prefix, suffix = template.split("{date}")
            where = f"paper_slug = {escape_sql(slug)}"
            if first:
                where += f" AND date >= {escape_sql(first)}"
            if last:
                where += f" AND date <= {escape_sql(last)}"
            stmts.append(f"UPDATE issues SET source_url = {escape_sql(prefix)} || date || {escape_sql(suffix)} WHERE {where};")
    return stmts


def run_sql(stmts, remote):
    location = "--remote" if remote else "--local"
    with tempfile.NamedTemporaryFile(mode="w", suffix=".sql", delete=False, encoding="utf-8") as f:
        f.write("\n".join(stmts))
        tmp = f.name
    try:
        result = subprocess.run(
            ["npx", "wrangler", "d1", "execute", DB_NAME, location, f"--file={tmp}"],
            cwd=WORKERS_DIR, capture_output=True, text=True,
        )
        if result.returncode != 0:
            print(f"  SQL error: {result.stderr[:300]}", file=sys.stderr)
            sys.exit(1)
        print("  OK")
    finally:
        os.unlink(tmp)


def main():
    parser = argparse.ArgumentParser(description="Set paper image credits and issue source links in D1")
    parser.add_argument("--remote", action="store_true")
    parser.add_argument("--local", action="store_true")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    if not args.remote and not args.local:
        print("Specify --remote or --local", file=sys.stderr)
        sys.exit(1)

    stmts = build_statements()
    if args.dry_run:
        print("\n".join(stmts))
        return

    print(f"Running {len(stmts)} statements...")
    run_sql(stmts, args.remote)


if __name__ == "__main__":
    main()
