#!/bin/bash
# wait-image.sh <name> <tag>: waits until ghcr.io/discreto/<name>:<tag> exists, prints archs and digest
n=$1; t=$2
until tok=$(curl -s "https://ghcr.io/token?scope=repository:discreto/$n:pull" | sed -E 's/.*"token":"([^"]+)".*/\1/') && curl -s -o /dev/null -w "%{http_code}" -H "Authorization: Bearer $tok" -H "Accept: application/vnd.oci.image.index.v1+json" https://ghcr.io/v2/discreto/$n/manifests/$t | grep -q 200; do sleep 20; done
curl -s -D /tmp/h-$n.txt -o /tmp/m-$n.json -H "Authorization: Bearer $tok" -H "Accept: application/vnd.oci.image.index.v1+json" https://ghcr.io/v2/discreto/$n/manifests/$t
echo "$n:$t $(grep -oE '"architecture": *"[a-z0-9]+"' /tmp/m-$n.json | sort -u | tr '\n' ' ') $(grep -i docker-content-digest /tmp/h-$n.txt | tr -d '\r')"
