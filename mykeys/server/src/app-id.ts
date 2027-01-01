/**
 * What makes this app's copy of the shared security code its own (scripts/sync-ui-kit.mjs copies the rest).
 * KEY_LABEL never changes: every key derived from SECRET_KEY, and so the data encrypted with it, depends on it.
 */
export const KEY_LABEL = "mykeys";
/** Passwords people pick for this app in particular, refused on top of the common ones [A07-2]. */
export const APP_PASSWORD_WORDS: readonly string[] = ["mykeys1234", "apikeys1234", "password-keys"];
