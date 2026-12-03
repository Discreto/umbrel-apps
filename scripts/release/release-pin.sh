#!/bin/bash
# release-pin.sh <name> <version> <release notes>: pins ghcr.io/discreto/<name>:<version>@digest in umbrel-apps-<name>,
# sets the manifest version and release notes. Run from the repo root.
set -euo pipefail
n=$1; v=$2; notes=$3; S=$(cd "$(dirname "$0")" && pwd)
out=$(timeout 900 bash "$S/wait-image.sh" "$n" "$v")
echo "$out"
grep -q amd64 <<<"$out" && grep -q arm64 <<<"$out" || { echo "not multi-arch" >&2; exit 1; }
d=$(grep -oE 'sha256:[0-9a-f]{64}' <<<"$out" | head -1)
sed -i -E "s#image: ghcr.io/discreto/$n:[^ ]+#image: ghcr.io/discreto/$n:$v@$d#" "umbrel-apps-$n/docker-compose.yml"
python3 - "umbrel-apps-$n/umbrel-app.yml" "$v" "$notes" <<'PY'
import sys, re
p, v, notes = sys.argv[1:]
s = open(p).read()
s = re.sub(r'^version: .*$', f'version: "{v}"', s, count=1, flags=re.M)
s = re.sub(r'^releaseNotes: >-\n(?:  .*\n|\n)*?(?=\S)', 'releaseNotes: >-\n  ' + notes + '\n\n', s, count=1, flags=re.M)
open(p, 'w').write(s)
PY
grep -n "image:" "umbrel-apps-$n/docker-compose.yml"; grep -n -A2 "^version\|^releaseNotes" "umbrel-apps-$n/umbrel-app.yml"
