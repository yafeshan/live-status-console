# Every cloud session in Claude Code's own logs of the last two weeks: `logs TAB record`, the newest record of each.
# The logs named are of the sessions it works for: those that were told its id by the session that started it on their
# behalf, else the one that started it.
logs="${CLAUDE_CONFIG_DIR:-$HOME/.claude}/projects"
{
  find "$logs" -maxdepth 2 -name '*.jsonl' -mtime -14 -exec grep -HF '{\"ccr\":{\"id\"' {} + 2>/dev/null
  find "$logs" -maxdepth 2 -name '*.jsonl' -mtime -14 -exec grep -HF '"content":"Another Claude session sent a message:\n<cross-session-message' {} + 2>/dev/null
} | LC_ALL=C awk '
{
  e = index($0, ".jsonl:")
  f = substr($0, 1, e - 1); sub(/.*\//, "", f)
}
index($0, "\"content\":\"Another Claude session sent a message:") {
  r = $0
  while (match(r, /(session|cse)_[A-Za-z0-9][A-Za-z0-9]*/)) {
    id = substr(r, RSTART, RLENGTH); r = substr(r, RSTART + RLENGTH)
    if (!((id, f) in told)) { told[id, f] = 1; who[id] = who[id] " " f }
  }
  next
}
{
  i = index($0, "{\\\"ccr\\\":{\\\"id\\\"")
  r = substr($0, i, 1600); gsub(/\t/, " ", r)
  split(r, p, "\""); id = p[6]; sub(/\\$/, "", id)
  if (substr($0, i - 8, 8) == "\"text\":\"" && index(r, "SESSION_STATUS_PENDING")) o[id] = f
  # Of two logs the one read later need not be the newer: what tells how long it took counts more.
  if (!(id in l) || index(r, "SESSION_STATUS_IDLE") || !index(l[id], "SESSION_STATUS_IDLE")) l[id] = r
}
END {
  for (id in l) {
    n = split(who[id], w, " "); names = ""
    for (k = 1; k <= n; k++) if (w[k] != o[id]) names = names (names == "" ? "" : " ") w[k]
    print (names == "" ? o[id] : names) "\t" l[id]
  }
}'
