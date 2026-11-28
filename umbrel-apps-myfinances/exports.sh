# Per-install secret for encrypting secrets at rest (CLAUDE.md U-09): one purpose-specific label.
# derive_entropy returns 64 hex characters, the 32-byte key the app expects in SECRET_KEY.
export APP_UMBREL_APPS_MYFINANCES_SECRET_KEY="$(derive_entropy "${app_entropy_identifier}-secret-key")"
