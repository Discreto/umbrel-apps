# Changelog

## 0.6.0 (2026-12-05)

- Sign in with Pocket ID: one passkey (Face ID, fingerprint or your phone) through your own Pocket ID server opens the app. Your account, role and data here stay as they are, and your password keeps working.
- Link your Pocket ID once in Settings → Pocket ID, or on the sign-in page by entering your password once. Accounts are never matched by name or email.
- Someone new can sign in with Pocket ID and ask for an account; an admin approves it in Settings → People, as before. People who only use Pocket ID confirm critical actions with their passkey.
- Admins connect the app to Pocket ID in Settings → Pocket ID. A Pocket ID sign-in lasts at most 24 hours, so someone removed in Pocket ID is out by the next day.

## 0.5.0 (2026-12-02)

- Several people can use the app: on the sign-in page anyone can ask for an account, and an admin approves or turns it down in Settings → People. Admins can also switch requests off.
- Admins and regular users: the first account is the admin. Admins add people, make others admin, turn accounts off or on, set new passwords and look after the settings that are the same for everyone.
- Each person has their own links and sees only those. What was already in the app now belongs to the first account.
- Lost your password and your recovery codes? The Umbrel's owner can still get in: the app gives a folder name to create in its data folder with Umbrel's Files app, then you choose a new password.
- Adding installed Umbrel apps automatically is set per person.

## 0.4.4 (2026-12-02)

- A lost connection now says so plainly (“Can't reach the app right now…”) instead of “Failed to fetch”, the same in every app.

## 0.4.3 (2026-12-02)

- Forms line up: a hint under one field no longer pushes the fields next to it down, and buttons in a form sit level with the boxes (the same in every app).
- Settings → delete everything: a short label (Type DELETE to confirm) with what it removes underneath, instead of a sentence that wrapped.

## 0.4.2 (2026-12-02)

- MyGallery has its own address now (mygallery.…): your tile moves there by itself.

## 0.4.1 (2026-12-01)

- MyPictures is now MyGallery (photos and videos): its tile is renamed by itself, unless you gave it your own name.

## 0.4.0 (2026-12-01)

- Your apps appear by themselves: this store's apps and your Umbrel home screen are added as tiles, each once. A tile you remove stays removed.
- “More apps” offers what's still missing, Home Assistant and File Browser included, one by one or all at once.
- Settings → Your apps switches automatic adding off.

## 0.3.0 (2026-12-01)

- MyCollections, MyPictures and MyFlights can be added with one click, with their own icons.
- The tiles of the store's apps get their description in the language you use.
- Dialog titles keep their icon on the same line; dates use Portuguese month names in Portuguese.

## 0.2.0 (2026-12-01)

- Portuguese dictionary; kit: i18n, collapsible panel, one scrollbar.

## 0.1.0 (2026-11-30)

- First release: tiles (name, http(s) address, note, store-app icon), add/edit/reorder/remove, one-click
  "add your umbrel-apps" at <app>.<parent domain>. Account, sessions, CSRF, headers, logging, public
  address, export and delete-all from the shared server base.
