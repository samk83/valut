#!/usr/bin/env python3
"""Where does the app rank in App Store search? Uses Apple's public search API (no account).

  python3 docs/aso/rank/rank.py                 # all countries in keywords.json -> results/<date>.csv
  python3 docs/aso/rank/rank.py kr jp           # only these countries
  python3 docs/aso/rank/rank.py --compare       # also print the change against the previous results file

Rank = position among up to 200 results (blank = not in the top 200). The API is close to,
but not the same as, the App Store app's own search; use it for trends, not exact positions.
"""
import csv, datetime, glob, json, os, sys, time, urllib.error, urllib.parse, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
cfg = json.load(open(os.path.join(HERE, "keywords.json"), encoding="utf-8"))
APP = cfg["app_id"]
args = [a for a in sys.argv[1:] if not a.startswith("--")]
countries = args or [k for k in cfg if not k.startswith("_") and k != "app_id"]


def search(term, country):
    url = "https://itunes.apple.com/search?" + urllib.parse.urlencode(
        {"term": term, "country": country, "entity": "software", "limit": 200})
    for attempt in range(3):
        try:
            return json.load(urllib.request.urlopen(url, timeout=30))["results"]
        except urllib.error.HTTPError as e:
            # 403/429 = Apple's rate limit on the public API: wait a full minute, then try again.
            time.sleep(60 if e.code in (403, 429) else 5 * (attempt + 1))
        except Exception:
            time.sleep(5 * (attempt + 1))
    return None


rows = []
for c in countries:
    for term in cfg[c]:
        res = search(term, c)
        if res is None:
            rows.append([c, term, "error", "", "", ""])
            continue
        ids = [r["trackId"] for r in res]
        rank = ids.index(APP) + 1 if APP in ids else ""
        top = res[0] if res else {}
        rows.append([c, term, rank, len(ids), top.get("trackName", ""), top.get("userRatingCount", "")])
        print(c, term, rank or "-", flush=True)
        time.sleep(3)  # be gentle with the public API

os.makedirs(os.path.join(HERE, "results"), exist_ok=True)
out = os.path.join(HERE, "results", datetime.date.today().isoformat() + ".csv")
prev = sorted(f for f in glob.glob(os.path.join(HERE, "results", "*.csv")) if f != out)
# A partial run (some countries only) keeps the other countries already measured today.
kept = []
if os.path.exists(out):
    with open(out, encoding="utf-8-sig", newline="") as f:
        kept = [r for r in list(csv.reader(f))[1:] if r and r[0] not in countries]
with open(out, "w", encoding="utf-8-sig", newline="") as f:
    w = csv.writer(f)
    w.writerow(["country", "keyword", "rank", "results", "top1", "top1_ratings"])
    w.writerows(kept + rows)
print("wrote", out)

if "--compare" in sys.argv and prev:
    old = {(r["country"], r["keyword"]): r["rank"] for r in csv.DictReader(open(prev[-1], encoding="utf-8-sig"))}
    print("\nchange since", os.path.basename(prev[-1]))
    for c, term, rank, *_ in rows:
        before = old.get((c, term), "")
        if str(before) != str(rank):
            print(f"  {c} {term}: {before or '-'} -> {rank or '-'}")
