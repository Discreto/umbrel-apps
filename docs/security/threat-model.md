# Threat notes: MyFinances (CLAUDE.md C-02, A06-1)

One note per feature: entry points, trust boundaries, data touched, abuse cases, mitigations.
Status of every CLAUDE.md rule is in [compliance.md](compliance.md).

## System overview

- One container (`web`, Node 22, non-root 1000:1000) serving a Hono API under `/api` and the built React app on port 8000.
- Data: SQLite `finances.db` in `/data` (bind mount `${APP_DATA_DIR}/data`), logo cache in `/data/logos`, encryption key in `/data/secret.key` only when no `SECRET_KEY` env is given.
- Reached through Umbrel's `app_proxy` (Umbrel login on by default), but the owner can turn "Require Umbrel login" off and the app can be reached over Tor and from the LAN. **Trust boundary: every HTTP request is untrusted until the app's own session check passes.**
- Single household account (one admin). There are no per-user objects, so IDOR between users doesn't apply; every object is the household's.
- Outbound network: merchant websites (logos) and, only when the user adds a key, the Anthropic API (tax module).

## STRIDE summary (whole app)

| Threat | Where | Mitigation |
|---|---|---|
| Spoofing | Login, sessions | Own login (Argon2id), random 256-bit session tokens stored hashed, HttpOnly + SameSite=Strict cookies, Secure over HTTPS, idle 12 h / absolute 30 days |
| Tampering | State-changing API calls | Session + Origin/Sec-Fetch-Site check (CSRF), schema validation, integer cents, transactions roll back |
| Repudiation | Admin actions | Security events log (DB + stdout JSON) with time, IP, request ID; shown under Settings → Security |
| Information disclosure | Amounts, exports, API key | Auth on every route except a small public allowlist, generic errors, API key encrypted (AES-256-GCM), never sent to the browser, no secrets in logs |
| Denial of service | Uploads, login, logo fetches, LLM calls | Body limits, rate limits, timeouts, size caps, pagination caps |
| Elevation of privilege | Container | Non-root, no extra capabilities, read-only root FS, no-new-privileges, no Docker socket or host mounts |

## Feature notes

### 1. First-run setup and login (new in 0.6.0)
- **Entry points:** `GET /api/auth/status`, `POST /api/auth/setup`, `POST /api/auth/login`, `POST /api/auth/recover`, `POST /api/auth/logout`, `POST /api/auth/password`, `POST /api/auth/recovery-codes`, `POST /api/auth/confirm`, `GET /api/auth/sessions`, `DELETE /api/auth/sessions`.
- **Trust boundary:** unauthenticated browser → server. Only `status`, `setup` (until an account exists), `login` and `recover` are public.
- **Data:** password hash (Argon2id, m=19 MiB, t=2, p=1), recovery code hashes (SHA-256 of 128-bit random codes), session token hashes, security events.
- **Abuse cases:** someone on the LAN creates the account first; password guessing; stolen cookie; CSRF from another site; recovery code reuse; account enumeration.
- **Mitigations:** setup locks permanently once an account exists (and is protected by Umbrel login by default during first run); progressive lockout per IP and for the account (5 failures → 1 min, doubling to 15 min) with generic errors; common-password list and length 8–128 with any characters; sessions rotate on login, are invalidated on logout, password change and recovery; recovery codes single-use, shown once, regenerable after re-entering the password; SameSite=Strict + Origin check.
- **Holiday payments (0.15):** `GET /api/trips/:id/transactions` and `POST /api/trips/:id/transactions/:txId/remove|restore`, behind the session like every data route; ids validated (404 for unknown holiday or transaction, 400 for any other action). Only a flag (`trip_excluded`) and the hand-made holiday link change; amounts and the transaction itself are never touched.
- **Owner reset (0.14, password and recovery codes both lost):** `POST /api/auth/owner-reset/start` returns a random folder name (`reset-` + 8 characters) and a 256-bit ticket for that browser (stored as SHA-256, in memory, 30 minutes, at most 10 open). `POST /api/auth/owner-reset/finish` with the ticket succeeds only when that folder exists in the data folder, which needs control of the server (Umbrel Files or a shell). Abuse: someone on the network starts a reset — useless without creating the folder; a guessed ticket — 256 bits, rate-limited and counted as a failed attempt; tricking the owner into creating an attacker's folder name — the attacker would also need the ticket, which the page never shows. The folder name is made by the server and checked against `^reset-[a-z0-9]{8}$` before any file access (no path input). Success sets the new password, drops every session, replaces the recovery codes, removes the folder and logs `password_reset_by_owner`.

### 2. Bank file import
- **Entry point:** `POST /api/import` (multipart).
- **Data:** transactions, IBANs, balances.
- **Abuse cases:** huge or binary files, zip bombs, XML entity expansion, formula injection in exports, crafted CSV causing heavy CPU.
- **Mitigations:** 10 MB file limit (413), text-only content check (rejects files with NUL bytes and known binary magic bytes such as ZIP/XLSX, PDF, images), fast-xml-parser without entity processing, file contents never stored on disk or executed, rows validated, amounts parsed to integer cents. CSV export prefixes cells starting with `= + - @` to prevent formula injection.

### 3. Merchant logos
- **Entry points:** `GET /api/logo/:domain`, `PUT /api/merchants` (user-entered website).
- **Abuse case:** SSRF: making the server fetch internal addresses (Umbrel's Docker network, the router, cloud metadata) or loop on redirects; SVG with script served from our origin.
- **Mitigations:** domain must be a public hostname (no IPs, no `localhost`, no single labels); DNS is resolved and every address checked against loopback, private, link-local, CGNAT, multicast, reserved, IPv6 ULA/link-local and metadata ranges; the connection is pinned to the checked address (no DNS-rebinding window); redirects followed manually (max 3) and re-checked; https/http only; 6 s timeout; 400 KB cap; only PNG/ICO/JPEG accepted, checked by magic bytes; SVG dropped; served with `Content-Security-Policy: default-src 'none'; sandbox`.

### 4. Dutch Tax Helper module (`/api/tax`)
- **Entry points:** everything under `/api/tax` (state, settings, files, extract, export).
- **Data:** tax figures, uploaded tax documents (stored as blobs in SQLite, never on the web root), Anthropic API key.
- **Abuse cases:** malicious uploads; prompt injection in documents steering the model; leaking the API key; cost abuse.
- **Mitigations:** behind the same session and CSRF checks; host-side upload limit 15 MB and allowlist by magic bytes (PDF, PNG, JPEG, plain text); API key encrypted at rest with AES-256-GCM by the host storage layer and never returned to the browser or exported; extraction rate-limited (10 per 10 minutes); model output is only shown as figures the user reviews and saves, never executed (module behaviour, L-01/L-02); extraction disabled in the browser preview.

### 5. Example data
- **Entry points:** `POST /api/example/start`, `DELETE /api/example`.
- **Abuse case:** wiping real data.
- **Mitigations:** start only on an empty app; delete only when the example flag is set; delete requires re-entering the password (re-auth within 5 minutes, A06-4) and runs in one transaction; tax data untouched.

### 6. Exports
- **Entry points:** `GET /api/export/*.csv`, `GET /api/export/all.json`.
- **Data:** all personal financial data.
- **Mitigations:** session required, rate-limited, logged as a security event, CSV formula-injection guard. No secrets included.

### 7. Bank files → tax return (new in 0.7.0)
- **Entry points:** `GET /api/insights/tax?year=`, `POST /api/insights/tax/apply`.
- **Data:** balances, income per payer, mortgage interest; writes two fields of the tax module's saved state.
- **Abuse cases:** overwriting tax figures, malformed input corrupting the tax state.
- **Mitigations:** session + CSRF like every route; year 2021–2026, field allowlist (`box3_bank`, `mortgage_interest`), integer cents within range; only writes when the user presses Use in return; refuses when the module's state format is unknown; logged as a security event. Wages are never written from bank data (net, not gross).

### 8. Health
- **Entry point:** `GET /api/health` (public): returns `{ "ok": true }` only, no version or counts.

### 9. Subscriptions: phone notifications, calendar address, exchange rates (new in 1.4.0)
- **Entry points:** `PUT /api/subscriptions` (new fields), `GET|PUT /api/subscriptions/phone`, `POST /api/subscriptions/phone/test`, `GET|POST|DELETE /api/subscriptions/calendar`, and the one public route `GET /api/calendar.ics?k=…`. An hourly job inside the app.
- **Trust boundary:** everything except the calendar feed is behind the session and CSRF checks. A calendar can't sign in, so the feed's address is the key.
- **Data:** names, prices and dates of subscriptions; an ntfy server, topic and token per person. Transactions, balances and accounts never leave through these routes.
- **Abuse cases:** guessing or leaking the feed address; reading someone else's subscriptions; an ntfy server address that reaches internal services (SSRF); a stolen session redirecting notifications; `javascript:` links; line injection in the calendar; a tampered exchange-rate answer.
- **Mitigations:**
  - Feed: 256-bit random token, looked up by its SHA-256 and kept AES-256-GCM encrypted so its owner can copy it again; in the query string, which logs never contain; read-only; only its owner's database is opened; stops when the account is turned off or removed; a new address revokes the old one; 60 requests per 10 minutes per IP; a wrong token and no feed give the same 404. It leaves out notes. Text values are escaped and lines folded (RFC 5545).
  - Making the feed address and saving the ntfy settings need the password again (A06-4) and are in the activity log.
  - ntfy: http(s) only, no path or credentials; loopback, link-local, metadata, unspecified and multicast addresses refused at every send; redirects refused; 15 s timeout. Private LAN addresses are allowed on purpose, as a self-hosted ntfy is the point. Remaining risk: DNS could change between the check and the request; what is sent is a fixed POST and the answer is never shown.
  - The ntfy address, topic and token are never in `GET /api/settings` or the exports; the token is encrypted at rest and only shown as "saved".
  - Exchange rates: one fixed https address (European Central Bank) through the same checked fetch as logos; only three-letter codes with a positive number are taken from the answer; nothing about the person is sent.
  - Website links: http(s) only, without credentials, opened with `noopener noreferrer`.

### 10. Budgets per category (new in 1.5.0)
- **Entry points:** `PUT /api/budgets`; `GET /api/month` also returns the budgets.
- **Trust boundary:** behind the session and CSRF checks like every route; nothing is sent anywhere.
- **Data:** one amount per category, in the person's own database.
- **Abuse cases:** changing someone else's budgets, malformed amounts or ids, a half-saved form.
- **Mitigations:** only the signed-in person's database is open during a request; ids must be existing main spending categories; whole cents from 0 to 1,000,000 euros; everything is checked before one transaction saves it.

### 11. Savings goals (new in 1.6.0)
- **Entry points:** `GET|POST /api/goals`, `PUT|DELETE /api/goals/:id`.
- **Trust boundary:** behind the session and CSRF checks like every route; nothing is sent anywhere.
- **Data:** a name, an amount, a date and optionally one of the person's accounts, in their own database. Included in the exports and wiped with the other data.
- **Abuse cases:** reading or changing someone else's goals by id, malformed values, filling the database.
- **Mitigations:** only the signed-in person's database is open during a request, so another person's id is a 404; names are length-capped and rendered as text; amounts are whole cents within a range; dates must exist; the account must be one of theirs; 100 goals at most.

### 12. Net worth over time (new in 1.7.0)
- **Entry points:** `GET /api/networth/history`, `POST /api/valuations`, `DELETE /api/valuations/:id`. `PUT /api/accounts` and `PUT /api/settings` now also keep the balance or home value with its date.
- **Trust boundary:** behind the session and CSRF checks like every route; nothing is sent anywhere.
- **Data:** dated balances and home values, in the person's own database. Included in the exports, wiped with the other data, and removed with their account.
- **Abuse cases:** reading or deleting someone else's values by id, malformed values, very long histories that make the calculation slow.
- **Mitigations:** only the signed-in person's database is open during a request, so another person's id is a 404; the account must be one of theirs; dates must exist and lie between 1990 and yesterday; whole cents within a range; 5000 values and 240 months at most.

### 13. Cash flow (new in 1.8.0)
- **Entry point:** `GET /api/cashflow?start=&end=`, read-only.
- **Trust boundary:** behind the session check like every route; nothing is sent anywhere and nothing new is stored.
- **Data:** totals per payer and per category from the person's own payments.
- **Abuse cases:** reading someone else's totals, malformed dates, payer names from a bank file used to inject markup.
- **Mitigations:** only the signed-in person's database is open during a request; both dates must exist and be in order; names are rendered as text.

### 14. Tags (new in 1.9.0)
- **Entry points:** `GET/POST /api/tags`, `PUT/DELETE /api/tags/:id`, `PUT /api/transactions/:id/tags`, `POST /api/transactions/tag` (many at once), and `tag=` on `GET /api/transactions`.
- **Trust boundary:** behind the session and CSRF checks like every route; nothing is sent anywhere.
- **Data:** tag names and colours and which transactions have them, in the person's own database. Included in the exports, wiped with the other data, and removed with their account.
- **Abuse cases:** using someone else's tag or transaction by id, a name or colour that injects markup or CSS or a spreadsheet formula, tagging everything by accident.
- **Mitigations:** only the signed-in person's database is open during a request, so another person's id is a 404; names are at most 40 characters and rendered as text; a colour must be `#rrggbb`; exported cells are protected against formulas; 200 tags at most; tagging many at once needs a filter with known fields; no transaction is changed or deleted by a tag.

### 15. Investment holdings (new in 1.10.0)
- **Entry points:** `GET/POST /api/holdings`, `PUT/DELETE /api/holdings/:id`, `PUT /api/holdings/prices`. `PUT/DELETE /api/accounts` now refuse to change the balance or type of, or to delete, an account that has holdings.
- **Trust boundary:** behind the session and CSRF checks like every route. Prices are typed by the person: no price service is contacted, so nothing about what someone owns leaves the Umbrel.
- **Data:** names, quantities, prices and costs, in the person's own database. Included in the exports, wiped with the other data, and removed with their account.
- **Abuse cases:** changing someone else's holdings by id, numbers so large that the sums go wrong, half-saved prices, markup or spreadsheet formulas in a name.
- **Mitigations:** only the signed-in person's database is open during a request, so another person's id is a 404; quantities, prices and costs are whole numbers within limits and multiplied without floating point; each change and the account's new balance are saved together or not at all; names are rendered as text and exports are protected against formulas; 500 holdings at most.
