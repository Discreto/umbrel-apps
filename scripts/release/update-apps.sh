#!/bin/bash
# update-apps.sh <app>=<version> [...]: asks the Umbrel to update each app once it offers the update, then waits
# until every one is ready at that version. Example: update-apps.sh streamscout=2.13.4
# Uses the Umbrel MCP server from the Claude Code config (umbrel-mcp.cjs).
D=$(cd "$(dirname "$0")" && pwd)
declare -A want=() asked=()
for a in "$@"; do want[umbrel-apps-${a%%=*}]=${a#*=}; done
[ ${#want[@]} -gt 0 ] || { echo "usage: $0 <app>=<version> ..." >&2; exit 2; }
for i in $(seq 1 80); do
  json=$(NODE_USE_ENV_PROXY=1 node "$D/umbrel-mcp.cjs" list_apps 2>/dev/null) || { sleep 15; continue; }
  done_all=1
  for id in "${!want[@]}"; do
    read st ver upd <<<"$(echo "$json" | python3 -c "import json,sys; a=[x for x in json.load(sys.stdin) if x['id']=='$id'][0]; print(a['state'], a['version'], a['updateAvailable'])")"
    [ "$st $ver" = "ready ${want[$id]}" ] && continue
    done_all=0
    if [ "$upd" = "True" ] && [ -z "${asked[$id]}" ] && [ "$st" = "ready" ]; then
      NODE_USE_ENV_PROXY=1 node "$D/umbrel-mcp.cjs" update_app "{\"appId\":\"$id\"}" >/dev/null 2>&1 && asked[$id]=1 && echo "updating $id"
    fi
  done
  [ $done_all = 1 ] && break
  sleep 20
done
echo "$json" | python3 -c "import json,sys; [print(x['id'].replace('umbrel-apps-',''), x['state'], x['version']) for x in json.load(sys.stdin) if x['id'].startswith('umbrel-apps-')]"
