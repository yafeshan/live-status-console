"""tables.html: both tables as one readable page, newest row first."""
import datetime as dt, json
from running import DATA as HERE
PARTS = (("h5", "Cost per 10 % of the 5-hour limit", "10 %"), ("week", "Cost per 1 % of the weekly limit", "1 %"))
STYLE = """body{font:16px system-ui,sans-serif;margin:24px auto;max-width:900px;padding:0 12px;background:#fff;color:#111}
table{border-collapse:collapse;width:100%}th,td{border:1px solid #bbb;padding:6px 10px;text-align:right}
th{background:#eee}tr:nth-child(even) td{background:#f7f7f7}td.per{font-weight:700}.wrap{overflow-x:auto}
@media(prefers-color-scheme:dark){body{background:#161616;color:#eee}th{background:#2a2a2a}
th,td{border-color:#444}tr:nth-child(even) td{background:#1f1f1f}}"""

def write(rows, absent=()):
    out = [f'<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
           f'<meta http-equiv="refresh" content="60"><title>Usage meter</title><style>{STYLE}</style>']
    for key, title, step in PARTS:
        if key in absent:
            continue
        out.append(f"<h2>{title}</h2>")
        if not rows.get(key):
            out.append("<p>No row yet.</p>")
            continue
        head = ("Time", "Limit used", "PC", "Cloud", "of which estimated", "Total", f"Per {step}", "Note")
        out.append('<div class="wrap"><table><tr>' + "".join(f"<th>{h}</th>" for h in head) + "</tr>")
        for r in reversed(rows[key]):
            when = dt.datetime.fromtimestamp(r["time"]).strftime("%d %b %H:%M")  # local time
            out.append(f"<tr><td>{when}</td><td>{r['from']} → {r['to']} %</td><td>${r['pc']:.2f}</td>"
                       f"<td>${r['cloud']:.2f}</td><td>${r.get('est', 0):.2f}</td><td>${r['pc'] + r['cloud']:.2f}</td>"
                       f"<td class=per>${r['per']:.2f}</td><td>{r['note']}</td></tr>")
        out.append("</table></div>")
    with open(HERE + "/tables.html", "w") as f:
        f.write("".join(out))

if __name__ == "__main__":
    with open(HERE + "/state.json") as f:
        state = json.load(f)
    write(state.get("rows", {}), state.get("absent", []))
