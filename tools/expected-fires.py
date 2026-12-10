"""Independent check of the warning rules: replays the sample contracts day by day in plain Python and writes the
warnings that must fire each day (tests/fixtures/expected-fires.json). The JavaScript tests compare against it.

Rules: a contract warns when it reaches 60, 30, 15 or 7 days before its expiry date, and once when it has expired;
each level fires once, on the first day the contract is at that level or beyond it (a day skipped never fires two).
Stock warns when a line drops below its minimum (and again when it reaches zero).
"""
import csv, json, datetime as dt, sys
START = dt.date(2026, 11, 15)
DAYS = 150

def rank(days):
    if days < 0: return 5
    if days <= 7: return 4
    if days <= 15: return 3
    if days <= 30: return 2
    if days <= 60: return 1
    return 0

NAMES = {1: "d60", 2: "d30", 3: "d15", 4: "d7", 5: "expired"}
rows = list(csv.DictReader(open("data/contratos-ejemplo.csv", encoding="utf-8-sig")))
last = {r["Clave"]: 0 for r in rows}
timeline = {}
for n in range(DAYS):
    today = START + dt.timedelta(days=n)
    fired = []
    for r in rows:
        exp = dt.date.fromisoformat(r["Vence"])
        k = rank((exp - today).days)
        if k > last[r["Clave"]]:
            fired.append(f'{r["Clave"]}:{NAMES[k]}')
        last[r["Clave"]] = k
    if fired:
        timeline[today.isoformat()] = fired

stock = list(csv.DictReader(open("data/inventario-ejemplo.csv", encoding="utf-8-sig")))
low = sum(1 for r in stock if 0 < float(r["Existencia"]) < float(r["Mínimo"]))
out = sum(1 for r in stock if float(r["Existencia"]) <= 0)
json.dump({"start": START.isoformat(), "days": DAYS, "contracts": timeline, "stock": {"low": low, "out": out, "lines": len(stock)}}, open("tests/fixtures/expected-fires.json", "w"), indent=1, ensure_ascii=False)
print(f"{sum(len(v) for v in timeline.values())} contract warnings over {len(timeline)} days; stock low={low} out={out}")
