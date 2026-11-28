#!/usr/bin/env bash
# Pins container images by their multi-arch index digest (CLAUDE.md U-03, A03-4).
#   scripts/pin-images.sh            pins the Node base image in app/Dockerfile (and dutch-tax/Dockerfile)
#   scripts/pin-images.sh <version>  also pins ghcr.io/<you>/my-finances:<version> in alexandre-finances/docker-compose.yml
# Needs Docker with buildx, and network access to the registries.
set -euo pipefail
cd "$(dirname "$0")/.."

digest() { docker buildx imagetools inspect "$1" --format '{{json .Manifest}}' | sed -E 's/.*"digest":"(sha256:[0-9a-f]{64})".*/\1/'; }
check_multiarch() {
  local out; out=$(docker buildx imagetools inspect "$1")
  grep -q "linux/amd64" <<<"$out" && grep -q "linux/arm64" <<<"$out" || { echo "$1 lacks linux/amd64 or linux/arm64" >&2; exit 1; }
}

BASE="node:22-bookworm-slim"
check_multiarch "$BASE"
D=$(digest "$BASE")
for f in app/Dockerfile dutch-tax/Dockerfile; do
  [ -f "$f" ] || continue
  sed -i.bak -E "s#^ARG NODE_IMAGE=.*#ARG NODE_IMAGE=${BASE}@${D}#; s#^FROM (--platform=\\\$BUILDPLATFORM )?node:22-bookworm-slim(@sha256:[0-9a-f]+)?#FROM \1${BASE}@${D}#" "$f" && rm -f "$f.bak"
  echo "pinned $BASE@$D in $f"
done

if [ "${1:-}" != "" ]; then
  IMG=$(grep -E '^\s+image: ghcr.io/' alexandre-finances/docker-compose.yml | sed -E 's/^\s+image: ([^:@]+).*/\1/')
  check_multiarch "$IMG:$1"
  D=$(digest "$IMG:$1")
  sed -i.bak -E "s#(image: ${IMG}):[^ ]+#\1:$1@${D}#" alexandre-finances/docker-compose.yml && rm -f alexandre-finances/docker-compose.yml.bak
  echo "pinned $IMG:$1@$D in alexandre-finances/docker-compose.yml"
fi
