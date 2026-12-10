#!/usr/bin/env bash
# Fails if any image reference still carries a placeholder (all-zero) digest, an unpinned tag or 'latest'.
# Used by CI before building ("base": Dockerfile only) and before publishing the package ("all").
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
mode="${1:-all}"
files=("$root/Dockerfile")
[[ "$mode" == "all" ]] && files+=("$root/../umbrel-apps-ai-queue/docker-compose.yml")
bad=0
for f in "${files[@]}"; do
  if grep -nE 'sha256:0{64}|ghcr\.io/OWNER/' "$f"; then echo "Placeholder pin in $f" >&2; bad=1; fi
  if grep -nE '^\s*image: [^@]+$' "$f"; then echo "Unpinned image in $f" >&2; bad=1; fi
  if grep -nE ':latest(@|$)' "$f"; then echo "'latest' tag in $f" >&2; bad=1; fi
done
exit $bad
