# MyLingo threat model

MyLingo holds each person's practice conversations, saved words, own scenarios and progress. Nothing in it is a secret,
but it is private: people write about their life when they practise.

- **Entry points:** `/api/me`, `/api/chats*` (list, start, read, message, retry, translate, help, word, listen, finish,
  delete), `/api/jobs/:id`, `/api/scenarios*`, `/api/words*`, `/api/progress`, `/api/settings/ai*`, `/api/settings/apis*`,
  `/api/settings/public-address`, `/api/security/events`, `/api/export/all`, `/api/data/delete-all`, `/api/auth/*`,
  `/api/admin/*`, `/health`. All but `/health` and sign-in need a session; state changes pass the CSRF guard.
- **Trust boundaries:** the browser; the AI chosen by an admin (Ollama on the network, Google Gemini or Anthropic
  Claude); the browser's own speech service; Pocket ID, when set up.
- **Data that leaves the Umbrel:** nothing until an admin picks an AI. With Ollama the text stays on the network. With
  Gemini or Claude the current conversation (its last messages) goes to that company, and with Gemini also the
  recording when someone speaks. Settings says so next to the choice. Without Gemini, speaking uses the browser's
  speech recognition, which in most browsers is a service of the browser's maker: said under the microphone's setting.
- **Abuse cases and mitigations:**
  - Another account reading or changing a conversation, word, scenario or running job (IDOR): every query carries
    `owner_id = me`, and a job remembers whose it is; unknown, malformed or someone else's id → 404.
  - The AI's answers are untrusted (L-01): read key by key, control characters removed, every text and list capped,
    shown by React as text and never as HTML. The AI has no tools and can change nothing except the conversation it
    answers in: goals can only be ticked by their number, saved words only by the person.
  - Prompt injection (L-02): what the person writes, their own scenarios and the transcript go in as JSON data, apart from the
    instructions. The worst result is a strange answer in the person's own conversation.
  - Keys (L-03): admin and recent password to set or remove; AES-256-GCM, key derived per install; never sent back
    (last four characters only), never logged, never in a prompt or an address.
  - Keys from MyKeys (when installed): asked for every minute at an address set by the package, in AES-256-GCM boxes
    under this app's own secret, so no other container can read or fake an answer; the copy is stored encrypted like an
    own key. The app lets go of its own key only when MyKeys says it has it. See `mykeys/docs/security/threat-model.md`.
  - SSRF: Gemini's and Anthropic's hosts are fixed in code. Only an admin with a recent password sets the Ollama address: http(s), no path,
    no credentials, link-local/metadata/multicast refused after DNS, redirects refused. Private addresses are allowed
    on purpose, because Ollama runs there. Accepted: between the check and the call DNS could change.
  - Spending the owner's plan, or keeping the Umbrel busy (L-04): per person 40 AI requests in 5 minutes and 600 a day,
    3 at the same time, one per conversation; bounded prompts (last 20 messages) and answers.
  - Recordings: at most 60 seconds of 16 kHz mono WAV (2 MB), checked by its header (type, channels, rate, length);
    kept in memory only for the call, never written to disk or logged.
  - The microphone: `Permissions-Policy: microphone=(self)`; the browser asks the person, and it records only between
    two presses of the button.
  - Resource abuse: 1,000 conversations, 200 messages in each, 5,000 words and 100 own scenarios per person; 1,000
    characters per message; 64 KB request bodies apart from recordings.
  - Logs hold the kind of request, the provider, the model and the time it took: never texts, words or recordings.
  - Deleting all data needs the password and typing DELETE; the export needs the password.
