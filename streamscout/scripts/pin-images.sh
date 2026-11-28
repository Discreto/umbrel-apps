#!/usr/bin/env sh
# Pins images by multi-arch index digest [U-03, A03-4].
#   scripts/pin-images.sh base                         → pin node:24-alpine in Dockerfile
#   scripts/pin-images.sh app <image:tag> <compose>    → pin the built app image in the Umbrel compose file
# Needs: docker buildx. Verifies that both linux/amd64 and linux/arm64 exist before writing.
set -eu

digest_of() {
  ref="$1"
  for arch in linux/amd64 linux/arm64; do
    docker buildx imagetools inspect "$ref" --format '{{range .Manifest.Manifests}}{{.Platform.OS}}/{{.Platform.Architecture}} {{end}}' | grep -q "$arch" \
      || { echo "error: $ref has no $arch image" >&2; exit 1; }
  done
  docker buildx imagetools inspect "$ref" --format '{{json .Manifest.Digest}}' | tr -d '"'
}

case "${1:-}" in
  base)
    d=$(digest_of node:24-alpine)
    sed -i.bak -E "s#node:24-alpine@sha256:[A-Za-z0-9_]+#node:24-alpine@${d}#g" Dockerfile && rm -f Dockerfile.bak
    echo "Dockerfile pinned to node:24-alpine@${d}" ;;
  app)
    ref="${2:?image:tag}"; compose="${3:?path to umbrel docker-compose.yml}"
    d=$(digest_of "$ref")
    repo="${ref%:*}"; tag="${ref##*:}"
    sed -i.bak -E "s#image: ${repo}:[^@[:space:]]+(@sha256:[A-Za-z0-9_]+)?#image: ${repo}:${tag}@${d}#" "$compose" && rm -f "$compose.bak"
    echo "$compose pinned to ${repo}:${tag}@${d}" ;;
  *) echo "usage: $0 base | app <image:tag> <compose-file>" >&2; exit 2 ;;
esac
