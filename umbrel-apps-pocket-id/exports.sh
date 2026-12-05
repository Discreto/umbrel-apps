# Pocket ID encrypts its OIDC signing keys and other secrets at rest with ENCRYPTION_KEY (at least 16 bytes).
# One purpose-specific derive_entropy label [U-09]: 64 hex characters, stable across restarts and updates.
export APP_UMBREL_APPS_POCKET_ID_ENCRYPTION_KEY="$(derive_entropy "${app_entropy_identifier}-encryption-key")"
