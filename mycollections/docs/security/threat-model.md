# MyCollections threat model

MyCollections holds your collections: names, item details you type, and photos you upload.

- **Entry points:** `/api/collections*`, `/api/items*`, `/api/photos*` (upload, view, delete, describe),
  `/api/photos/:id/enhance`, `/api/items/:id/photos-order`, `/api/wishlist`, `/api/search`, `/api/stats`, `/api/settings/ai*`, `/api/settings/search`, `/api/settings/public-address`,
  `/api/export/all`, `/api/data/delete-all`, `/api/auth/*`, `/health`. All but `/health` and sign-in need a session.
- **Trust boundaries:** the browser (untrusted input), the app's data folder, the AI provider you choose
  (Ollama on your network, or Anthropic), the web search service (Tavily) and the web pages it finds.
- **Data:** item text (plain, length-capped, `<` `>` refused, rendered by React as text), photos, the Anthropic
  key (AES-256-GCM, shown only as …last4), settings.
- **Abuse cases and mitigations:**
  - Malicious upload (SVG/HTML posing as an image, polyglots, huge files): type decided by magic bytes
    (JPEG/PNG/WebP only), 12 MB cap (413), 12 photos per item, random file names outside the web root (0600),
    served only through `/api/photos/:id` with the detected type, `nosniff` and `CSP: default-src 'none'; sandbox`.
  - Path traversal: stored names must match `^[0-9a-f]{32}\.bin$` before any file access.
  - SSRF through the Ollama address: http(s) only, no credentials/paths, link-local/metadata/multicast blocked
    after DNS, redirects refused, only Ollama API paths called. Anthropic: fixed host.
  - Prompt injection via text in a photo: the model only returns a description, which is cleaned (no control
    characters, HTML or markdown, 1,000 chars) and shown as text; nothing is saved until you press "Use it".
  - Cost / abuse of the AI: 30 descriptions per hour, model downloads 10 per hour.
  - Destructive actions: deleting a collection or all data needs your password again (A06-4); deleting an
    item asks for confirmation.
  - IDOR: single owner account; every id is looked up and 404s when unknown; photo reorder only touches that
    item's photos.

## Research and photo tools (1.1.0, 9 Dec 2026)

- **Entry points:** `POST /api/photos/:id/describe` (now: look, search, read, check, write), `GET/PUT /api/settings/search`,
  `POST /api/photos/:id/enhance`, `PUT /api/items/:id/photos-order`, `DELETE /api/photos/:id`.
- **Data touched:** the item's photos (to the chosen AI only, as before), search words built from what is visible on
  the item (to Tavily; never the photos), source page text (memory only, never stored except titles/URLs in the
  report), the Tavily key (AES-256-GCM, AAD `setting:tavily_key`, shown only as …last4).
- **Abuse cases and mitigations:**
  - Tavily key leak: stored encrypted, set only by an admin with a recent password (401 reauth otherwise),
    never returned by any API, sent only in the `Authorization` header to the fixed host `api.tavily.com`,
    redacted from logs (`key` matches the redaction filter).
  - SSRF through URLs in search results (A01-4): `research/page.ts` fetches only http(s) on ports 80/443 without
    credentials; every address a name resolves to is checked inside the socket's own DNS lookup (no re-resolve
    gap) and refused for loopback, RFC 1918 (incl. the Umbrel Docker network 10.21/16), CGNAT, link-local and
    cloud metadata, ULA, multicast and documentation ranges; at most 3 redirects, each re-checked; text/html or
    text/plain only, 1.5 MB, 12 s. Tests: `tests/research.test.ts`.
  - Keys from MyKeys (when installed): asked for every minute at an address set by the package, in AES-256-GCM boxes
    under this app's own secret, so no other container can read or fake an answer; the copy is stored encrypted like an
    own key. The app lets go of its own key only when MyKeys says it has it. See `mykeys/docs/security/threat-model.md`.
  - Prompt injection from photos or web pages (L-02): the model has no tools; its answers are read key by key with
    caps; web text is marked as data in every prompt. Fabricated or misattributed citations: the app checks that
    each quote is really in the cited source, that the claim's numbers are in it, that it shares the claim's
    words, that it isn't only from shops/forums, and that "object" claims speak about the object, not only the
    event. Anything else is UNVERIFIED and never reaches the description writer. Descriptions lose any sentence
    with a URL or a number the verified facts don't contain.
  - Model output rendering (L-01): the report is plain markdown read by `report.tsx` (no HTML; links http(s) only,
    `noopener noreferrer nofollow`).
  - Resource use: at most 3 searches and 5 sources per run (Tavily free plan: 1,000/month), 2 AI jobs at once,
    30 runs/hour; Enhance photo one at a time, 60/hour, sharp with a 50-megapixel input limit, cache off,
    one thread.
  - Enhance photo: input is an already stored, type-checked photo; output is a new JPEG with a random name; the
    original is never changed; 12-photo cap; another person's photo is 404.
  - Photo order: the list must be exactly the item's photos (no partial list, duplicate or foreign id: 400).
  - Dependency: `sharp` 0.35.6 (lovell, the de-facto Node image library; prebuilt libvips for linux-x64/arm64 musl,
    no install script needed). Checked on the npm registry on 9 Dec 2026.
