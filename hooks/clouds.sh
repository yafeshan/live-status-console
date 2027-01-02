# Every cloud session in Claude Code's own logs of the last two weeks: `logs TAB record`, the newest record of each.
# The logs named are of the sessions it works for: those that were told its id by the session that started it on their
# behalf and those that wrote to it (work is handed on from one session to the next), else the one that started it.
logs="${CLAUDE_CONFIG_DIR:-$HOME/.claude}/projects"
# A message from another session stands as `prompt` where it came in the middle of a turn.
find "$logs" -maxdepth 2 -name '*.jsonl' -mtime -14 -exec grep -HF \
  -e '{\"ccr\":{\"id\"' \
  -e '"content":"Another Claude session sent a message:\n<cross-session-message' \
  -e '"prompt":"<cross-session-message' \
  -e '"name":"SendMessage","input":{"to":"' {} + 2>/dev/null | LC_ALL=C awk '
{
  e = index($0, ".jsonl:")
  f = substr($0, 1, e - 1); sub(/.*\//, "", f)
}
index($0, "\"name\":\"SendMessage\",\"input\":{\"to\":\"") {
  r = $0; mark = "\"name\":\"SendMessage\",\"input\":{\"to\":\""
  while (i = index(r, mark)) {
    r = substr(r, i + length(mark)); to = substr(r, 1, index(r, "\"") - 1); sub(/ \[[a-z0-9]+\]$/, "", to)
    if (!((to, f) in sent)) { sent[to, f] = 1; wrote[to] = wrote[to] " " f }
  }
  next
}
index($0, "\"content\":\"Another Claude session sent a message:") || index($0, "\"prompt\":\"<cross-session-message") {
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
    title = ""
    if (match(l[id], /\\"title\\": *\\"[^"\\]+/)) { title = substr(l[id], RSTART, RLENGTH); sub(/.*"/, "", title) }
    n = split(who[id] " " wrote[id] " " (title == "" ? "" : wrote[title]), w, " "); names = ""
    for (k = 1; k <= n; k++) if (w[k] != o[id] && !index(" " names " ", " " w[k] " ")) names = names (names == "" ? "" : " ") w[k]
    print (names == "" ? o[id] : names) "\t" l[id]
  }
}'
