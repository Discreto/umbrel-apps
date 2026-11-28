# One derive_entropy per secret, each with its own label [U-09].
export APP_UMBREL_APPS_STREAMSCOUT_SECRET_KEY="$(derive_entropy "${app_entropy_identifier}-secret-key")"
