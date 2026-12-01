#!/usr/bin/env bash
# Fails if any image reference still carries a placeholder (all-zero) digest or an OWNER placeholder.
# Used by CI before building a release.
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
mode="${1:-all}"   # "base" = Dockerfile only (before building), "all" = also compose files (before publishing the package)
files=("$root/Dockerfile")
[[ "$mode" == "all" ]] && files+=("$root/../umbrel-apps-mycollections/docker-compose.yml" "$root/app/docker-compose.yml")
bad=0
for f in "${files[@]}"; do
  if grep -nE 'sha256:0{64}|ghcr\.io/OWNER/' "$f"; then echo "Placeholder pin in $f" >&2; bad=1; fi
  if grep -nE '^\s*image: [^@]+$' "$f"; then echo "Unpinned image in $f" >&2; bad=1; fi
  if grep -nE ':latest(@|$)' "$f"; then echo "'latest' tag in $f" >&2; bad=1; fi
done
exit $bad
