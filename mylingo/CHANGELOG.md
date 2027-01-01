# Changelog

## 1.1.0 (2027-01-01)

- Keys can come from the new app MyKeys: `server/src/mykeys/` (the same in every app) asks it every minute over an encrypted, per-app channel and keeps an encrypted copy, so the app works when MyKeys is stopped. Keys saved in the app are offered to MyKeys and let go only once they are safe there.
- While MyKeys answers, Settings → APIs shows the keys without changing them (409), and Settings → AI offers only an AI with a key, and Ollama when it answers. Without MyKeys nothing changes.

## 1.0.0

- Conversations with an AI in seven languages (Dutch first), at CEFR level A1 to C1: 18 roleplays with three goals each, free conversation, and own roleplays.
- Every message is checked: a better sentence and up to three short reasons, in British English or European Portuguese.
- Speaking: a recording that Gemini writes down, or the browser's speech recognition; answers read aloud with the device's voices at three speeds.
- Translate a line, get ideas for what to say, press a word to look it up and save it.
- Look back on a conversation: what went well, what to work on, useful words.
- Saved words with spaced review, a daily goal, a streak and milestones.
- AI by choice: Gemini or Claude with an own key, or Ollama (through AI Queue when installed). Requests run in the background.
- The shared UI kit and sign-in of the other apps; English (UK) and Portuguese (Portugal).
