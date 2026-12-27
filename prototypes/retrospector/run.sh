#!/usr/bin/env bash
# PROTOTYPE. Usage: run.sh <gathered dir> <issue>. Runs the draft prompt with the decided model and limits.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); dir=$(realpath "$1")
sed "s#{{ISSUE_NUMBER}}#$2#g; s#{{INPUT_DIR}}#$dir/evidence#g" "$here/retrospector.md" | awk 'n>=2{print} /^---$/{n++}' > "$dir/prompt.md"
cd "$dir/evidence"
claude -p --model claude-sonnet-5-5 --effort high --max-turns 40 --max-budget-usd 3 --tools "Read,Skill" --allowed-tools "Read,Skill" --setting-sources "" --strict-mcp-config --no-session-persistence --plugin-dir "$here/../.." --output-format json < "$dir/prompt.md" > "$dir/result.json"
node -e 'const r=JSON.parse(require("fs").readFileSync(process.argv[1]));console.log(r.subtype,"turns",r.num_turns,"$",r.total_cost_usd,"ms",r.duration_ms)' "$dir/result.json"
