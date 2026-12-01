#!/usr/bin/env bash
# Resolves the multi-arch index digest of the Node base image and writes it into the Dockerfile [A03-4].
#   scripts/pin-base-image.sh [node:24-alpine]
# Run it when you want a newer base image (Dependabot also proposes updates).
set -euo pipefail
tag="${1:-node:24-alpine}"
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
out="$(docker buildx imagetools inspect "$tag")"
for p in linux/amd64 linux/arm64; do grep -q "$p" <<<"$out" || { echo "$tag lacks $p" >&2; exit 1; }; done
digest="$(awk '/^Digest:/ {print $2; exit}' <<<"$out")"
[[ "$digest" =~ ^sha256:[0-9a-f]{64}$ ]] || { echo "Could not read digest" >&2; exit 1; }
sed -i.bak -E "s#^ARG NODE_IMAGE=.*#ARG NODE_IMAGE=${tag}@${digest}#" "$root/Dockerfile" && rm -f "$root/Dockerfile.bak"
echo "Base image pinned: ${tag}@${digest}"
