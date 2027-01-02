#!/usr/bin/env python3
"""Cost per 10 % of the 5-hour limit and per 1 % of the weekly limit.

feed   : take the official percentages from the panel (no agent; counts this computer only)
ticks  : read the percentages every minute with a tiny Haiku call (for the watcher agent)
wait   : wait for a new row, then say which cloud sessions the watcher agent has to read
record : after the cloud sessions were read with get_session, add their cost to the rows

The tables, the state and line.txt go to ~/.claude/live-status-console/meter, or to $USAGE_METER_DIR
(with $CLAUDE_CONFIG_DIR set, to live-status-console/meter in there).
"""
import contextlib, datetime as dt, fcntl, glob, json, os, subprocess, sys, time
import running
import page

HERE = running.DATA
STATE, PENDING = HERE + "/state.json", HERE + "/pending.json"
LOGS = running.LOGS
TABLES = {  # key: (rate_limit window, step in %, file, title)
    "h5": ("five_hour", 10, HERE + "/table_5h.md", "Cost per 10 % of the 5-hour limit"),
    "week": ("seven_day", 1, HERE + "/table_week.md", "Cost per 1 % of the weekly limit"),
}
POLL_S, MAX_WAIT_S = 60, 6600

def load(path, default):
    try:
        with open(path) as f:
            return json.load(f)
    except FileNotFoundError:
        return default

def save(path, obj):
    with open(path + ".tmp", "w") as f:
        json.dump(obj, f)
    os.replace(path + ".tmp", path)

def utc(t):
    return dt.datetime.fromtimestamp(t, dt.timezone.utc)

def probe():
    """Official percentages, taken from the rate limit event of a minimal Haiku call."""
    r = subprocess.run(
        ["claude", "-p", "ok", "--model", "haiku", "--output-format", "stream-json", "--verbose",
         "--no-session-persistence", "--strict-mcp-config", "--tools", "",
         "--setting-sources", "", "--system-prompt", "Reply: ok"],
        capture_output=True, text=True, timeout=120, cwd=HERE, stdin=subprocess.DEVNULL)
    for line in r.stdout.splitlines():
        d = json.loads(line)
        if d.get("type") == "rate_limit_event":
            w = d["rate_limit_info"]["unifiedWindows"]
            return {k: {"pct": round(v["utilization"] * 100), "resets": v["resetsAt"]}
                    for k, v in w.items() if k in ("five_hour", "seven_day")}
    raise RuntimeError("no rate_limit_event: " + (r.stderr or r.stdout)[-300:])

def cloud_reads(after):
    """What get_session answered since `after`: only answers to such calls, and only on the session asked about."""
    found, calls, dec = {}, {}, json.JSONDecoder()
    for f in glob.glob(LOGS + "/**/*.jsonl", recursive=True):
        if os.path.getmtime(f) < after:
            continue
        with open(f, errors="replace") as fh:
            for line in fh:
                if "__get_session" not in line and "tool_result" not in line:
                    continue
                d = running.record_in(line) or {}
                message, stamp = d.get("message"), d.get("timestamp")
                content = message.get("content") if isinstance(message, dict) else None
                if not stamp or not isinstance(content, list) or running.when(stamp) < after:
                    continue
                for b in content:
                    if not isinstance(b, dict):
                        continue
                    if b.get("type") == "tool_use" and b.get("name", "").endswith("__get_session"):
                        calls[b["id"]] = (b.get("input") or {}).get("session_id")
                    elif b.get("type") == "tool_result" and b.get("tool_use_id") in calls:
                        text = running.text_in(b.get("content"))
                        i = text.find('{"ccr":{"id"')
                        if i < 0:
                            continue
                        try:
                            c = dec.raw_decode(text[i:])[0]["ccr"]
                            if c.get("environment_kind") != "anthropic_cloud" or not running.same_session(c["id"], calls[b["tool_use_id"]]):
                                continue
                            usage = (c.get("external_metadata") or {}).get("usage") or {}
                            found[c["id"]] = {"cost": usage.get("cost_usd"), "made": running.when(c["created_at"]), "end": running.when(c["updated_at"])}
                        except (ValueError, KeyError, TypeError, AttributeError):
                            pass
    return found

@contextlib.contextmanager
def locked():
    """The ticker and `record` both rewrite state.json; one at a time."""
    with open(HERE + "/state.lock", "w") as f:
        fcntl.flock(f, fcntl.LOCK_EX)
        yield

def tick(now, at):
    """Add a row for every step passed. Needs no cloud read; cloud costs are filled in by `record`."""
    with locked():
        state = load(STATE, {})
        rows = state.setdefault("rows", {})
        late = at - state.get("last_probe", at) > 180
        state["last_probe"] = at
        added = False
        # A plan without one of the limits: its old figure is no longer shown, its rows are kept.
        absent = [key for key, (window, *_) in TABLES.items() if not now.get(window)]
        changed = absent != state.get("absent", [])
        state["absent"] = absent
        for key, (window, step, _, _) in TABLES.items():
            mark, cur = state.get(key), now.get(window)
            if not cur:
                continue
            same = mark and abs(mark["resets"] - cur["resets"]) < 600
            if mark and (cur["resets"] < mark["resets"] - 600 or (same and cur["pct"] < mark["pct"])):
                continue  # an older reading, from a session that has not asked for a while
            if same:
                if cur["pct"] // step <= mark["pct"] // step:
                    continue
                rows.setdefault(key, []).append({"time": at, "start": mark["time"], "end": at, "from": mark["pct"],
                                                 "to": cur["pct"], "step": step, "late": late})
                added = True
            state[key] = {"time": at, "pct": cur["pct"], "resets": cur["resets"]}
        if added:
            publish(state)
            if not os.path.exists(PENDING):
                save(PENDING, {"time": at})
        elif changed:
            show(state)
        save(STATE, state)

def feed(five, five_resets, week, week_resets):
    """The panel's reading; `-` for a limit the plan does not have."""
    read = {"five_hour": (five, five_resets), "seven_day": (week, week_resets)}
    tick({k: {"pct": int(pct), "resets": int(resets)} for k, (pct, resets) in read.items() if pct != "-"}, time.time())

def ticks():
    end = time.time() + MAX_WAIT_S
    while time.time() < end:
        try:
            tick(probe(), time.time())
        except Exception as e:
            print("tick failed:", e, flush=True)
        time.sleep(POLL_S)
    print("TICKS_ENDED: start `ticks` again.")

def wait():
    end = time.time() + MAX_WAIT_S
    while not os.path.exists(PENDING):
        if time.time() > end:
            print("NOTHING_YET: start `wait` again.")
            return
        time.sleep(15)
    p = load(PENDING, {})
    last = load(STATE, {}).get("cloud_read_at", time.time() - 86400)
    print(f"READ_CLOUD: list_sessions (limit 100), then get_session on EVERY anthropic_cloud session "
          f"with updated_at >= {utc(last - 600):%Y-%m-%dT%H:%M:%SZ} or status RUNNING or bucket WORKING. Then run: "
          f"python3 {os.path.abspath(__file__)} record <number of get_session calls>")

def cloud_in(ledger, live, start, end, estimated_only=False):
    """Cloud cost falling in (start, end]: each session's cost is placed where its messages were.
    A session whose messages were not read is spread evenly from its creation to its last update."""
    total = 0.0
    for sid, x in ledger.items():
        made, last = x["made"], x.get("end", x["made"])
        if x["cost"] is None or (estimated_only and not x.get("est")):
            continue
        msgs = (live.get(sid) or {}).get("msgs") or {}
        whole = sum(w for _, w, _ in msgs.values())
        if whole:
            total += x["cost"] * sum(w for t, w, _ in msgs.values() if start < t <= end) / whole
        elif last > made:
            total += x["cost"] * max(0, min(end, last) - max(start, made)) / (last - made)
        elif start < made <= end:
            total += x["cost"]
    return total

def write_table(key, rows):
    window, step, table, title = TABLES[key]
    with open(table, "w") as f:
        f.write(f"# {title}\n\n| time (UTC) | from % | to % | PC $ | cloud $ | of which estimated $ | total $ | $ per {step} % | note |\n"
                "|---|---|---|---|---|---|---|---|---|\n")
        for r in rows:
            f.write(f"| {utc(r['time']):%m-%d %H:%M} | {r['from']} | {r['to']} | {r['pc']:.2f} | {r['cloud']:.2f} | {r.get('est', 0):.2f} "
                    f"| {r['pc'] + r['cloud']:.2f} | {r['per']:.2f} | {r['note']} |\n")

def publish(state, complete=True):
    """Recompute the rows of the last 24 hours from the logs and the cloud ledger, then rewrite the tables."""
    rows, ledger, live = state.get("rows", {}), state.get("ledger", {}), state.get("live", {})
    new = [r for rs in rows.values() for r in rs if r["end"] > time.time() - 86400]
    if not new:
        return
    pc_messages = running.local_messages(min(r["start"] for r in new))
    for key in TABLES:
        rs = rows.get(key, [])
        for r in rs:
            if r not in new:
                continue
            r["pc"] = sum(c for t, c in pc_messages if r["start"] < t <= r["end"])
            r["cloud"] = cloud_in(ledger, live, r["start"], r["end"])
            r["est"] = cloud_in(ledger, live, r["start"], r["end"], True)
            gained = r["to"] - r["from"]
            r["per"] = (r["pc"] + r["cloud"]) / gained * r["step"] if gained > 0 else 0.0
            notes = []
            if not state.get("cloud_read_at"):
                notes.append("this computer only")
            elif r["end"] > state["cloud_read_at"]:
                notes.append("cloud not read yet")
            elif any(x["cost"] is None and x["made"] < r["end"] for x in ledger.values()) or (r is rs[-1] and not complete):
                notes.append("cloud incomplete")
            if r.get("late"):
                notes.append("noticed late")
            r["note"] = ", ".join(notes)
        if rs:
            write_table(key, rs)
            state.setdefault("latest", {})[key] = round(rs[-1]["per"], 2)
    show(state)

def show(state):
    """The page and the line, without a limit that is not reported."""
    latest, absent = state.get("latest", {}), state.get("absent", [])
    page.write(state.get("rows", {}), absent)
    with open(HERE + "/line.txt", "w") as f:
        f.write(" | ".join(f"{name} ${latest[k]:.2f}" if k in latest else f"{name} waiting"
                           for k, name in (("h5", "10% 5h"), ("week", "1% week")) if k not in absent) + "\n")

def record(expected, partial=False):
    p, state = load(PENDING, None), load(STATE, {})
    if not p:
        print("nothing pending; run `wait`")
        return
    reads = cloud_reads(p["time"])
    complete = len(reads) >= expected
    ledger = state.get("ledger", {})
    live = state.setdefault("live", {})
    seen = running.pages(p["time"])
    rows = state.get("rows", {})
    first = min([r["start"] for rs in rows.values() for r in rs] + [p["time"]])
    first = max(first, p["time"] - 86400)
    calls = []
    for sid, x in reads.items():
        entry = live.setdefault(sid, {})
        if (x["cost"] is not None and x["end"] < first) or entry.get("done") == p["time"]:
            continue
        call = running.advance(sid, entry, seen.get(sid, []))
        if call:
            calls.append(call)
        else:
            entry["done"] = p["time"]
    if calls and not partial:
        with locked():
            now = load(STATE, {})
            now["live"] = live
            save(STATE, now)
        print("READ_EVENTS: make each of these list_events calls, then run the same record command again:")
        print("\n".join(calls))
        return
    for sid, x in reads.items():
        msgs = live[sid].get("msgs", {})
        if msgs:
            x["end"] = max(t for t, _, _ in msgs.values())
        if x["cost"] is None:
            if msgs:
                x.update(cost=running.estimate(msgs), est=True)
        elif ledger.get(sid, {}).get("est"):
            with open(HERE + "/estimate_check.log", "a") as f:
                f.write(f"{sid} estimated {ledger[sid]['cost']:.2f} final {x['cost']:.2f}\n")
    ledger.update(reads)
    with locked():
        state = load(STATE, {})          # the ticker may have added rows meanwhile
        # A step passed while the sessions were being read is not covered: it is asked about next.
        newer = [r["time"] for rs in state.get("rows", {}).values() for r in rs if r["time"] > p["time"]]
        state.update(ledger=ledger, live=live, cloud_read_at=p["time"] if newer else time.time())
        publish(state, complete)
        save(STATE, state)
        if newer:
            save(PENDING, {"time": max(newer)})
        else:
            os.remove(PENDING)
    print(f"recorded ({len(reads)} cloud sessions read, {expected} expected). Now run `wait` again.")

if __name__ == "__main__":
    if sys.argv[1:2] == ["ticks"]:
        ticks()
    elif sys.argv[1:2] == ["feed"] and len(sys.argv) == 6:
        feed(*sys.argv[2:])
    elif sys.argv[1:2] == ["wait"]:
        wait()
    elif sys.argv[1:2] == ["record"] and len(sys.argv) >= 3:
        record(int(sys.argv[2]), "--partial" in sys.argv)
    else:
        sys.exit(__doc__)
