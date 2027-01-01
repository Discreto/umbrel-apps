export APP_UMBREL_APPS_MYCOLLECTIONS_SECRET_KEY="$(derive_entropy "${app_entropy_identifier}-secret-key")"

# This app's token for AI Queue (if installed): "mycollections.<HMAC-SHA256(AI Queue's key, "mycollections")>", the same value
# AI Queue checks. Only this app's own token reaches its container, never the key itself [U-09, U-10].
_ai_queue_key="$(derive_entropy "app-umbrel-apps-ai-queue-seed-client-key")"
export APP_UMBREL_APPS_MYCOLLECTIONS_AI_QUEUE_TOKEN="mycollections.$(printf "%s" "mycollections" | openssl dgst -sha256 -hmac "${_ai_queue_key}" | sed 's/^.* //')"
unset _ai_queue_key

# This app's secret for MyKeys (if installed): "mycollections.<HMAC-SHA256(MyKeys' key, "mycollections")>", the same value MyKeys
# derives. Only this app's own secret reaches its container, never the key itself [U-09, U-10].
_mykeys_key="$(derive_entropy "app-umbrel-apps-mykeys-seed-client-key")"
export APP_UMBREL_APPS_MYCOLLECTIONS_MYKEYS_TOKEN="mycollections.$(printf "%s" "mycollections" | openssl dgst -sha256 -hmac "${_mykeys_key}" | sed 's/^.* //')"
unset _mykeys_key
