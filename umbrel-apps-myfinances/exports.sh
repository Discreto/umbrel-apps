# Per-install secret for encrypting secrets at rest (CLAUDE.md U-09): one purpose-specific label.
# derive_entropy returns 64 hex characters, the 32-byte key the app expects in SECRET_KEY.
export APP_UMBREL_APPS_MYFINANCES_SECRET_KEY="$(derive_entropy "${app_entropy_identifier}-secret-key")"

# This app's secret for MyKeys (if installed): "myfinances.<HMAC-SHA256(MyKeys' key, "myfinances")>", the same value MyKeys
# derives. Only this app's own secret reaches its container, never the key itself [U-09, U-10].
_mykeys_key="$(derive_entropy "app-umbrel-apps-mykeys-seed-client-key")"
export APP_UMBREL_APPS_MYFINANCES_MYKEYS_TOKEN="myfinances.$(printf "%s" "myfinances" | openssl dgst -sha256 -hmac "${_mykeys_key}" | sed 's/^.* //')"
unset _mykeys_key
