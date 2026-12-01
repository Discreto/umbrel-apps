# MyCollections threat model

MyCollections holds your collections: names, item details you type, and photos you upload.

- **Entry points:** `/api/collections*`, `/api/items*`, `/api/photos*` (upload, view, delete, describe),
  `/api/wishlist`, `/api/search`, `/api/stats`, `/api/settings/ai*`, `/api/settings/public-address`,
  `/api/export/all`, `/api/data/delete-all`, `/api/auth/*`, `/health`. All but `/health` and sign-in need a session.
- **Trust boundaries:** the browser (untrusted input), the app's data folder, and the AI provider you choose
  (Ollama on your network, or Anthropic).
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
