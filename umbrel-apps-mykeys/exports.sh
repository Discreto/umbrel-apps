export APP_UMBREL_APPS_MYKEYS_SECRET_KEY="$(derive_entropy "${app_entropy_identifier}-secret-key")"

# Each app's secret is derived from this key. An app's own exports.sh derives the same key from this exact label and
# passes only its own secret on to its container [U-09, U-10].
export APP_UMBREL_APPS_MYKEYS_CLIENT_KEY="$(derive_entropy "app-umbrel-apps-mykeys-seed-client-key")"
