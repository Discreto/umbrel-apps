# MyCollections threat model

MyCollections holds a list of tiles: a name, a web address, a short note. Nothing else.

- **Entry points:** `/api/links*`, `/api/settings/public-address`, `/api/export/all`, `/api/data/delete-all`,
  `/api/auth/*`. All behind the app's own account (deny by default, every route in the 401 test), CSRF
  (Origin + Sec-Fetch-Site), 64 KB JSON bodies.
- **Abuse cases:** a stored `javascript:` or `data:` link running script when clicked (only http/https without
  credentials are stored, and the page checks again before rendering a link); script in names or notes (plain
  text only, rendered by React as text); tabnabbing (links open with `rel="noopener noreferrer"`); icon paths
  (an allowlist of four bundled icons, never a URL).
- **No outbound requests:** the server never fetches the addresses; it only stores them.
- **Same account and session base as MyParcels:** see `../myparcels/docs/security/threat-model.md`.
