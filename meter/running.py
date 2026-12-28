"""Estimated cost of cloud sessions that are still running, from the token counts on their messages.

Output token counts on those messages are placeholders, so only input and cache tokens are priced
and the result is scaled by factors.json (official total / input-side price, from finished sessions).
"""
import datetime as dt, glob, json, os, re, subprocess, tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
CONFIG = os.environ.get("CLAUDE_CONFIG_DIR") or os.path.expanduser("~/.claude")
DATA = os.environ.get("USAGE_METER_DIR") or CONFIG + "/live-status-console/meter"
os.makedirs(DATA, exist_ok=True)
LOGS = CONFIG + "/projects"
SAVED = re.compile(r"saved to:? (/\S+?/tool-results/[\w.-]+?\.(?:txt|json))")

def when(s):
    return dt.datetime.fromisoformat(s.replace("Z", "+00:00")).timestamp()

def record_in(line):
    """A line of a transcript, or None where it is not whole (yet) or no record."""
    try:
        d = json.loads(line)
        return d if isinstance(d, dict) else None
    except ValueError:
        return None

def text_in(content):
    """The text of a tool result; one that Claude Code saved to a file of its own is read from there."""
    if isinstance(content, list):
        content = "".join(x.get("text") or "" for x in content if isinstance(x, dict))
    if not isinstance(content, str):
        return ""
    m = SAVED.search(content[:2000])
    if m and os.path.realpath(m.group(1)).startswith(os.path.realpath(LOGS) + "/"):
        try:
            with open(m.group(1), errors="replace") as f:
                content = f.read()
            if content.lstrip().startswith("["):  # saved as a list of content blocks
                content = "".join(x.get("text") or "" for x in json.loads(content) if isinstance(x, dict))
        except (OSError, ValueError):
            return ""
    return content

def same_session(a, b):
    """The same session under its two spellings, session_X and cse_X."""
    return str(a).split("_")[-1] == str(b).split("_")[-1]

def pages(after):
    """list_events results read since `after`, per session id."""
    calls, out, dec = {}, {}, json.JSONDecoder()
    for f in glob.glob(LOGS + "/**/*.jsonl", recursive=True):
        if os.path.getmtime(f) < after:
            continue
        with open(f, errors="replace") as fh:
            for line in fh:
                if "list_events" not in line and "tool_result" not in line:
                    continue
                d = record_in(line) or {}
                content = (d.get("message") or {}).get("content") if isinstance(d.get("message"), dict) else None
                if not d.get("timestamp") or when(d["timestamp"]) < after or not isinstance(content, list):
                    continue
                for b in content:
                    if not isinstance(b, dict):
                        continue
                    if b.get("type") == "tool_use" and b.get("name", "").endswith("__list_events"):
                        calls[b["id"]] = b["input"]
                    elif b.get("type") == "tool_result" and b.get("tool_use_id") in calls:
                        text = text_in(b.get("content"))
                        i = text.find('{"ccr":{')
                        if i < 0:
                            continue
                        try:
                            page = dec.raw_decode(text[i:])[0]["ccr"]
                        except (ValueError, KeyError):
                            continue
                        args = calls[b["tool_use_id"]]
                        if not isinstance(page, dict) or not args.get("session_id"):
                            continue
                        out.setdefault(args["session_id"], []).append((args, page))
    return out

def messages(page):
    for e in page.get("data", []):
        a = e.get("assistant")
        if not a:
            continue
        msg = (a.get("internal_anthropic_catchall") or a).get("message") or {}
        if msg.get("id") and msg.get("usage"):
            yield msg["id"], {"model": msg["model"], "usage": msg["usage"], "time": when(e["created_at"])}

def advance(sid, entry, read):
    """Take in the pages read for one running session. Returns the next call needed, or None."""
    msgs = entry.setdefault("msgs", {})
    for _, page in read:
        msgs.update(weights(dict(messages(page))))
    cursor = entry.get("cursor")
    call = f'list_events session_id={sid} kinds=["assistant"] limit=100'
    if cursor:
        chain = [p for a, p in read if a.get("after_id")]
        if not chain:
            return f"{call} after_id={cursor}"
        last = chain[-1]
        if last.get("has_more"):
            return f"{call} after_id={last['last_id']}"
        entry["cursor"] = last.get("last_id") or cursor
        return None
    back = [(a, p) for a, p in read if not a.get("after_id")]
    if not back:
        return call
    if all(p.get("has_more") for _, p in back):
        return f"{call} before_id={back[-1][1]['first_id']}"
    newest = [p for a, p in back if not a.get("before_id")]
    entry["cursor"] = newest[-1].get("last_id") if newest else None
    return None

KINDS = ("input", "output", "cache_read", "write_5m", "write_1h")

def _ccusage_price(model, kind, tokens):
    """ccusage's API list price for `tokens` tokens of one kind."""
    u = {"input_tokens": 0, "output_tokens": 0}
    if kind == "input":
        u["input_tokens"] = tokens
    elif kind == "output":
        u["output_tokens"] = tokens
    elif kind == "cache_read":
        u["cache_read_input_tokens"] = tokens
    else:
        u["cache_creation_input_tokens"] = tokens
        u["cache_creation"] = {"ephemeral_5m_input_tokens": tokens if kind == "write_5m" else 0,
                               "ephemeral_1h_input_tokens": tokens if kind == "write_1h" else 0}
    with tempfile.TemporaryDirectory() as tmp:
        os.makedirs(tmp + "/projects/p")
        now = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")
        with open(tmp + "/projects/p/s.jsonl", "w") as f:
            f.write(json.dumps({"type": "assistant", "timestamp": now, "sessionId": "s", "requestId": "r",
                                "message": {"id": "m", "model": model, "usage": u}}) + "\n")
        r = subprocess.run(["npx", "-y", "ccusage@20.1.5", "claude", "daily", "--json"],
                           cwd=tmp,  # not the project's folder, whose .npmrc could name another source
                           capture_output=True, text=True, timeout=600, check=True,
                           env=dict(os.environ, CLAUDE_CONFIG_DIR=tmp, DO_NOT_TRACK="1", CCUSAGE_NO_TELEMETRY="1"))
    return json.loads(r.stdout)["totals"]["totalCost"]

def unit_prices(model):
    """Price per token of each kind, asked from ccusage once per model and kept in prices.json."""
    with open(HERE + "/prices.json") as f:
        known = json.load(f)
    try:
        with open(DATA + "/prices.json") as f:
            known.update(json.load(f))
    except FileNotFoundError:
        pass
    if model not in known:
        known[model] = {k: _ccusage_price(model, k, 100000) / 100000 for k in KINDS}
        with open(DATA + "/prices.json", "w") as f:
            json.dump(known, f)
    return known[model]

def cost_of(model, u, output=True):
    p = unit_prices(model)
    made = u.get("cache_creation_input_tokens") or 0
    w5 = (u.get("cache_creation") or {}).get("ephemeral_5m_input_tokens")
    w1 = (u.get("cache_creation") or {}).get("ephemeral_1h_input_tokens")
    if w5 is None and w1 is None:
        w5, w1 = made, 0
    total = ((u.get("input_tokens") or 0) * p["input"] + (u.get("cache_read_input_tokens") or 0) * p["cache_read"]
             + (w5 or 0) * p["write_5m"] + (w1 or 0) * p["write_1h"])
    if output:
        total += (u.get("output_tokens") or 0) * p["output"]
    return total

def weights(msgs):
    """[time, input-side price] per message."""
    return {i: [m["time"], cost_of(m["model"], m["usage"], output=False), m["model"]] for i, m in msgs.items()}

def estimate(msgs):
    with open(HERE + "/factors.json") as f:
        factors = json.load(f)
    return sum(w * factors.get(model, factors["default"]) for _, w, model in msgs.values())

def local_messages(after):
    """(time, cost) of every message in this PC's logs after `after`, each message counted once."""
    found = {}
    for f in glob.glob(LOGS + "/**/*.jsonl", recursive=True):
        if os.path.getmtime(f) < after:
            continue
        with open(f, errors="replace") as fh:
            for line in fh:
                if '"usage"' not in line:
                    continue
                try:
                    d = json.loads(line)
                    m, t = d["message"], when(d["timestamp"])
                    u, model = m["usage"], m["model"]
                except (ValueError, KeyError, TypeError):
                    continue
                if not isinstance(u, dict) or not isinstance(model, str):
                    continue
                if d.get("type") != "assistant" or t < after or model.startswith("<"):
                    continue
                key = (m.get("id"), d.get("requestId"))
                old = found.get(key)
                if not old or (u.get("output_tokens") or 0) >= (old[2].get("output_tokens") or 0):
                    found[key] = (old[0] if old else t, model, u)
    return [(t, cost_of(model, u)) for t, model, u in found.values()]
