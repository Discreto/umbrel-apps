#!/bin/bash
# release.sh <image> <version> "<release notes>": after the app's release commit is pushed and CI is building it,
# waits for ghcr.io/discreto/<image>:<version>, pins it by digest in umbrel-apps-<image>, commits the pin, pushes
# the working branch and main, then installs it on the Umbrel. Run from the repository root. One at a time.
set -uo pipefail
D=$(cd "$(dirname "$0")" && pwd)
n=$1; v=$2; notes=$3
BRANCH=${BRANCH:-$(git branch --show-current)}
timeout 3000 bash "$D/wait-image.sh" "$n" "$v" || { echo "$n:$v image not published (check CI)"; exit 1; }
bash "$D/release-pin.sh" "$n" "$v" "$notes" >/dev/null || { echo "$n pin failed"; exit 1; }
git add "umbrel-apps-$n" && git -c user.name=Claude -c user.email=noreply@anthropic.com commit -q -m "umbrel-apps-$n: pin $v by digest

Threat note: package pin only; image by index digest (amd64 + arm64).

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" || exit 1
for i in 1 2 3; do git push -q origin "$BRANCH" && git push -q origin "$BRANCH:main" && break; sleep 10; done
bash "$D/update-apps.sh" "$n=$v" | grep "^$n "
