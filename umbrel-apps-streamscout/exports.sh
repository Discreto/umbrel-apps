# One derive_entropy per secret, each with its own label [U-09].
export APP_UMBREL_APPS_STREAMSCOUT_SECRET_KEY="$(derive_entropy "${app_entropy_identifier}-secret-key")"

# This app's secret for MyKeys (if installed): "streamscout.<HMAC-SHA256(MyKeys' key, "streamscout")>", the same value MyKeys
# derives. Only this app's own secret reaches its container, never the key itself [U-09, U-10].
_mykeys_key="$(derive_entropy "app-umbrel-apps-mykeys-seed-client-key")"
export APP_UMBREL_APPS_STREAMSCOUT_MYKEYS_TOKEN="streamscout.$(printf "%s" "streamscout" | openssl dgst -sha256 -hmac "${_mykeys_key}" | sed 's/^.* //')"
unset _mykeys_key
