# The key every app's AI Queue token is derived from: token = "<app id>.<HMAC-SHA256(key, app id)>".
# Each app that uses the queue computes its own token in its own exports.sh from the same label, so no token is
# copied by hand, and one app's token can't pass for another app [U-09, U-10].
export APP_UMBREL_APPS_AI_QUEUE_CLIENT_KEY="$(derive_entropy "app-umbrel-apps-ai-queue-seed-client-key")"
