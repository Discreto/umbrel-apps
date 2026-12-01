#!/usr/bin/env bash
# Writes the multi-arch index digest of a released image into both compose files.
#   scripts/pin-images.sh ghcr.io/<owner>/mycollections 1.0.0 [sha256:<digest>]
# Without a digest argument it is looked up with `docker buildx imagetools inspect`.
# CI calls this with the digest returned by docker/build-push-action.
set -euo pipefail

image="${1:?usage: pin-images.sh <image> <version> [digest]}"
version="${2:?usage: pin-images.sh <image> <version> [digest]}"
digest="${3:-}"

if [[ ! "$image" =~ ^[a-z0-9./-]+$ ]]; then echo "Invalid image name: $image" >&2; exit 1; fi
if [[ ! "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then echo "Version must look like 1.2.3" >&2; exit 1; fi

if [[ -z "$digest" ]]; then
  digest="$(docker buildx imagetools inspect "${image}:${version}" --format '{{json .Manifest}}' | sed -n 's/.*"digest":"\(sha256:[0-9a-f]\{64\}\)".*/\1/p' | head -n1)"
  platforms="$(docker buildx imagetools inspect "${image}:${version}")"
  for p in linux/amd64 linux/arm64; do
    grep -q "$p" <<<"$platforms" || { echo "Image is missing platform $p" >&2; exit 1; }
  done
fi
if [[ ! "$digest" =~ ^sha256:[0-9a-f]{64}$ ]]; then echo "Bad digest: $digest" >&2; exit 1; fi

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ref="${image}:${version}@${digest}"
for f in "$root/../umbrel-apps-mycollections/docker-compose.yml" "$root/app/docker-compose.yml"; do
  sed -i.bak -E "s#^(\s*image: )ghcr\.io/[^ ]*mycollections:[^ ]*#\1${ref}#" "$f" && rm -f "$f.bak"
  grep -q "$ref" "$f" || { echo "Failed to update $f" >&2; exit 1; }
done
sed -i.bak -E "s#^version: \".*\"#version: \"${version}\"#" "$root/../umbrel-apps-mycollections/umbrel-app.yml" && rm -f "$root/../umbrel-apps-mycollections/umbrel-app.yml.bak"
echo "Pinned ${ref}"
