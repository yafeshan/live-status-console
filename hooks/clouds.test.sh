#!/bin/sh
# Runs clouds.sh on invented logs: sh hooks/clouds.test.sh
here=$(cd "$(dirname "$0")" && pwd)
export CLAUDE_CONFIG_DIR=$(mktemp -d)
logs=$CLAUDE_CONFIG_DIR/projects/p
mkdir -p "$logs"
made() { printf '%s\n' '{"content":[{"type":"text","text":"{\"ccr\":{\"id\":\"session_'"$1"'\", \"title\":\"'"$1"'\", \"session_status\":\"SESSION_STATUS_PENDING\"}}"}]}'; }
told() { printf '%s\n' '{"message":{"role":"user","content":"Another Claude session sent a message:\n<cross-session-message from=\"x\">\n'"$1"' opened: session_'"$1"', ok.\n"}}'; }
{ made asked; made own; } > "$logs/starter.jsonl"
told asked > "$logs/asker.jsonl"
# Read about in a tool's answer, not told.
told own | sed 's/"content":"Another/"content":"Look: Another/' > "$logs/reader.jsonl"
got=$(sh "$here/clouds.sh" | sed 's/{.*title\\":\\"\([a-z]*\).*/\1/' | sort)
want=$(printf 'asker\tasked\nstarter\town')
if [ "$got" = "$want" ]; then echo "ok"; else printf 'fail\n%s\n' "$got"; exit 1; fi
