"""python3 meter/test_meter.py: the meter on invented logs."""
import json, os, tempfile, time
tmp = tempfile.mkdtemp()
os.environ["CLAUDE_CONFIG_DIR"] = tmp
os.environ.pop("USAGE_METER_DIR", None)
import running, usage_meter as um

os.makedirs(running.LOGS + "/p/s/tool-results")
now = time.time()
stamp = um.utc(now).strftime("%Y-%m-%dT%H:%M:%S.000Z")

def ccr(sid, cost):
    return json.dumps({"ccr": {"id": sid, "environment_kind": "anthropic_cloud", "created_at": stamp, "updated_at": stamp,
                               "external_metadata": {"usage": {"cost_usd": cost}}}}, separators=(",", ":"))

def line(kind, *blocks):
    return json.dumps({"type": kind, "timestamp": stamp, "message": {"content": list(blocks)}}) + "\n"

def call(i, sid):
    return {"type": "tool_use", "id": i, "name": "mcp__x__get_session", "input": {"session_id": sid}}

def answer(i, text):
    return {"type": "tool_result", "tool_use_id": i, "content": [{"type": "text", "text": text}]}

saved, outside = running.LOGS + "/p/s/tool-results/a.txt", tmp + "/tool-results"
os.makedirs(outside)
for path, sid in ((saved, "session_C"), (outside + "/a.txt", "session_D")):
    with open(path, "w") as f:
        f.write(ccr(sid, 7))
with open(running.LOGS + "/p/s.jsonl", "w") as f:
    f.write(line("assistant", call("1", "session_A"), call("2", "session_B"), call("3", "session_C"), call("4", "session_D")))
    f.write(line("user", answer("1", ccr("cse_A", 5))))
    f.write(line("user", answer("2", ccr("session_X", 5))))                    # another session than asked about
    f.write(line("user", answer("3", "saved to: " + saved)))
    f.write(line("user", answer("4", "saved to: " + outside + "/a.txt")))      # a file elsewhere
    f.write(line("user", {"type": "text", "text": ccr("session_Y", 5)}))       # only said
    f.write(json.dumps({"type": "assistant", "timestamp": stamp, "message": {"model": "m", "usage": None}}) + "\n")
    f.write('{"type":"user","message":{"content":[{"type":"tool_result","external_metadata')  # half written
reads = um.cloud_reads(now - 60)
assert {k: v["cost"] for k, v in reads.items()} == {"cse_A": 5, "session_C": 7}, reads
assert running.pages(now - 60) == {} and running.local_messages(now - 60) == []
assert running.DATA == tmp + "/live-status-console/meter"

# A step passed while the cloud was being read is asked about next.
row = {"start": now - 50, "end": now, "from": 0, "to": 10, "step": 10, "late": False}
um.save(um.STATE, {"rows": {"h5": [dict(row, time=now - 40), dict(row, time=now - 5)]}})
um.save(um.PENDING, {"time": now - 40})
um.record(2, partial=True)
assert um.load(um.PENDING, None) == {"time": now - 5}
um.record(2, partial=True)
assert um.load(um.PENDING, None) is None

# A plan without the 5-hour limit: the week goes on, the old 5-hour figure is not shown, and comes back with the limit.
later = int(now) + 9000
um.save(um.STATE, {"rows": {"h5": [dict(row, time=now - 5, pc=1, cloud=0, per=1, note="")]}, "latest": {"h5": 32.09, "week": 20.0},
                   "h5": {"time": now, "pct": 10, "resets": later}, "week": {"time": now, "pct": 1, "resets": later}})
shown = lambda name: open(um.HERE + "/" + name).read()
um.feed("-", "-", "1", later)
assert shown("line.txt") == "1% week $20.00\n" and "5-hour" not in shown("tables.html")
um.feed("-", "-", "2", later)
state = um.load(um.STATE, {})
assert [(r["from"], r["to"]) for r in state["rows"]["week"]] == [(1, 2)] and len(state["rows"]["h5"]) == 1
assert "5h" not in shown("line.txt") and "1% week $" in shown("line.txt")
um.feed("10", later, "2", later)
assert shown("line.txt").startswith("10% 5h $") and "5-hour" in shown("tables.html")
print("ok")
