# MyCollections

A self-hosted catalogue for your collections (pins, lanyards, coins, stamps…) on Umbrel.

- **Collections** as covers made of their latest items; inside, **items** as photo cards or a list, with
  search, tags and several orders.
- **Items**: up to 12 photos (the first is the cover), description, tags, when and how you got it, price,
  condition, where it's kept, notes.
- **Suggest from the photo**: an AI writes the description. By default **Ollama** on your Umbrel with a
  vision model (download it from Settings → AI descriptions), so photos never leave your network; or Claude
  with your Anthropic key.
- **Wishlist** of what you're still looking for, and **statistics** per collection and per year.
- English (UK) and Portuguese (Portugal); own account (username + password, recovery codes), Settings →
  Public address, export and delete-all, same design and security base as the other apps of this store.

Photos are stored in the app's data folder (`photos/`, random names, 0600) and in Umbrel backups.
Install, development and release work like MyParcels (`../myparcels/README.md`), with `mycollections`
as the name and port 3965 on Umbrel.
