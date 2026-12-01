# MyCollections

A small self-hosted start page for Umbrel: a tile for each of your apps that opens the app's own address
(for example its Cloudflare tunnel address), so your apps open from anywhere. Umbrel's own app links use
the dashboard's address plus the app's port, which a tunnel can't carry; the mycollections's tiles don't have
that problem.

- **Add your umbrel-apps with one click:** opened at e.g. `apps.example.com`, it offers MyFinances,
  StreamScout, CV Matcher and MyParcels at `<app>.example.com`.
- **Any other address:** Home Assistant, files, anything with a web address.
- **Edit mode:** rename, reorder and remove tiles.
- Own account (username + password, recovery codes), Settings → Public address, export and delete-all,
  same design and security base as the other apps of this store.

Install, development and release work like MyParcels (`../myparcels/README.md`), with `mycollections` as the name
and port 3963 on Umbrel.
