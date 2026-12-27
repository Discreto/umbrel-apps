#!/bin/bash
# wait-image.sh <name> <tag>: waits until ghcr.io/discreto/<name>:<tag> exists, prints archs and digest.
# First waits for the image build (build-<name>.yml) of the latest main commit that changed <name>/ to succeed:
# a tag can already exist from an earlier build of the same version (it is pushed again on every build), and
# reading it too early pins that older image.
n=$1; t=$2
wf=".github/workflows/build-$n.yml"
if [ -f "$wf" ]; then
  git fetch -q origin main
  want=$(git log -1 --format=%H origin/main -- "$n")
  for i in $(seq 1 60); do
    ok=""
    for s in $(gh api "repos/Discreto/umbrel-apps/actions/workflows/build-$n.yml/runs?branch=main&event=push&status=success&per_page=10" --jq '.workflow_runs[].head_sha' 2>/dev/null); do
      git fetch -q origin main
      if git merge-base --is-ancestor "$want" "$s" 2>/dev/null; then ok=$s; break; fi
    done
    [ -n "$ok" ] && break
    sleep 20
  done
  [ -n "$ok" ] || { echo "no successful image build yet for ${want:0:7} ($wf)" >&2; exit 1; }
fi
until tok=$(curl -s "https://ghcr.io/token?scope=repository:discreto/$n:pull" | sed -E 's/.*"token":"([^"]+)".*/\1/') && curl -s -o /dev/null -w "%{http_code}" -H "Authorization: Bearer $tok" -H "Accept: application/vnd.oci.image.index.v1+json" https://ghcr.io/v2/discreto/$n/manifests/$t | grep -q 200; do sleep 20; done
curl -s -D /tmp/h-$n.txt -o /tmp/m-$n.json -H "Authorization: Bearer $tok" -H "Accept: application/vnd.oci.image.index.v1+json" https://ghcr.io/v2/discreto/$n/manifests/$t
echo "$n:$t $(grep -oE '"architecture": *"[a-z0-9]+"' /tmp/m-$n.json | sort -u | tr '\n' ' ') $(grep -i docker-content-digest /tmp/h-$n.txt | tr -d '\r')"
