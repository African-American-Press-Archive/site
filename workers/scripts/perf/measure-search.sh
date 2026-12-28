#!/bin/bash
# measure-search.sh — Fire searches over one keep-alive connection while tailing the Worker; print client, I/O, CPU and wall per request.
# Usage (from workers/): scripts/perf/measure-search.sh   — needs wrangler login (uses wrangler tail).
# Columns: client = round trip from here; wall/cpu = Worker (from tail); io and the rest = Server-Timing.
S=$(mktemp -d)
cd "$(dirname "$0")/../.."
(npx wrangler tail dangerouspress --format json > $S/tail.jsonl 2>/dev/null &); sleep 8
python3 - <<'PY' > $S/client.txt
import http.client, random, time, re
c = http.client.HTTPSConnection('dangerouspress.org')
Q = ['Lelia+Mundell','Garvey','lynching','church&sort=date-desc','Garvey&paper=chicago-defender','zzqxvw']
for qs in Q*3:
    cb = random.random()
    t=time.time(); c.request('GET', f'/search?q={qs}&cb={cb}', headers={'User-Agent':'Mozilla/5.0'}); r=c.getresponse(); r.read()
    st=r.getheader('Server-Timing') or ''
    g=lambda n: (re.search(n+r';dur=(\d+)',st) or [None,'-'])[1]
    print(f'{cb}\t{qs}\t{(time.time()-t)*1000:.0f}\t{g("total")}\t{g("d1_papers")}\t{g("phase1")}\t{g("excerpts")}\t{g("d1_facets")}')
PY
sleep 6; pkill -f "wrangler tail dangerouspress"
python3 - $S <<'PY'
import json,sys,re,statistics
S=sys.argv[1]
buf=open(f'{S}/tail.jsonl').read(); dec=json.JSONDecoder(); i=0; cpu={}
while i<len(buf):
    while i<len(buf) and buf[i].isspace(): i+=1
    if i>=len(buf): break
    o,i=dec.raw_decode(buf,i)
    url=o.get('event',{}).get('request',{}).get('url','')
    m=re.search(r'cb=([\d.]+)',url)
    if m: cpu[m.group(1)]=(o.get('cpuTime'),o.get('wallTime'))
rows={}
for line in open(f'{S}/client.txt'):
    cb,qs,client,tot,pap,p1,r2,fac=line.rstrip('\n').split('\t')
    c,w=cpu.get(cb,(None,None))
    rows.setdefault(qs,[]).append((int(client),tot,pap,p1,r2,fac,c,w))
print(f"{'search':32}{'client':>8}{'wall':>7}{'cpu':>6}{'io':>6}{'papers':>8}{'phase1':>8}{'r2':>6}{'facets':>8}")
for qs,rs in rows.items():
    med=lambda k: statistics.median([float(r[k]) for r in rs if r[k] not in (None,'-')]) if any(r[k] not in (None,'-') for r in rs) else float('nan')
    print(f"{qs:32}{med(0):8.0f}{med(7):7.0f}{med(6):6.0f}{med(1):6.0f}{med(2):8.0f}{med(3):8.0f}{med(4):6.0f}{med(5):8.0f}")
PY
