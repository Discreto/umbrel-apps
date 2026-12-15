# MyVouchers

Your gift cards and vouchers in one place (Bongo, Podium, IKEA, Ticketmaster, KLM, …), with reminders before
they expire and, where the organisation publishes them, offers you could use a voucher on. Self-hosted on Umbrel.

- **Per voucher:** organisation, description, amount and balance left, currency, expiry date, voucher code, PIN
  (optional), the website where you use it / check its balance / get it again, a note.
- **Codes and PINs** are stored AES-256-GCM encrypted (key from the per-install secret), shown only on Show or
  Copy, and never put in notifications.
- **Expiry reminders** with ntfy (ntfy.sh or the ntfy app on your Umbrel): 30, 7 and 1 day before by default,
  or any up to five of 60/30/14/7/3/1/0 days. One notification per threshold, the nearest only.
- **Offers to use it on:** each voucher can watch one page of its organisation, ideally an RSS/Atom feed, or an
  offers web page. Once a day the app reads it from your Umbrel and lists what is new on the voucher (prices
  found in the title, and whether they fit the balance), optionally only items mentioning your keywords, with
  one ntfy notification. The first read only remembers what is there.
- **Archive:** mark a voucher used, or update what is left; used and expired vouchers move to Archive.
- Shared UI kit, sign-in (own accounts, admin approval, recovery codes, Pocket ID), Settings layout, Public
  address, English (UK) and Portuguese (Portugal), like the other apps of this store.

## Why offers work this way (privacy)

There is no shared "deals" API that knows Bongo, Podium, IKEA and KLM, and the ones that exist are affiliate or
tracking services. So MyVouchers only fetches the one address you give it, from your Umbrel, without cookies,
Referer or anything about you or the voucher; the shop sees a plain request once a day. Nothing goes to a third
party. Offers addresses must be public (local network, Docker and metadata addresses are refused, also after
DNS and redirects). The admin can switch the daily check off for everyone in Settings → General → Offers.

## Run it

- Outside Umbrel: `docker compose -f app/docker-compose.yml up -d`, open http://<host>:8080, create your account.
- Development: `npm ci`, `npm run dev:server` (PORT 8080, DATA_DIR set) and `npm run dev:web`.
- Checks: `npm run typecheck`, `npm test`, `npm run build`.

Data lives in `DATA_DIR` (`myvouchers.sqlite`, `secret.key`); on Umbrel `~/umbrel/app-data/umbrel-apps-myvouchers/data`.
