/** Release notes shown in What's new (newest first). Keep CHANGELOG.md in step. */
export interface Release { version: string; date: string; title: string; summary: string; items: string[] }

export const RELEASES: Release[] = [
  {
    version: "0.7.0", date: "2026-12-05", title: "Sign in with Pocket ID",
    summary: "Sign in with a passkey through Pocket ID, your own sign-in server.",
    items: [
      "Sign in with Pocket ID: one passkey (Face ID, fingerprint or your phone) through your own Pocket ID server opens the app. Your account, role and data here stay as they are, and your password keeps working.",
      "Link your Pocket ID once in Settings → Pocket ID, or on the sign-in page by entering your password once. Accounts are never matched by name or email.",
      "Someone new can sign in with Pocket ID and ask for an account; an admin approves it in Settings → People, as before. People who only use Pocket ID confirm critical actions with their passkey.",
      "Admins connect the app to Pocket ID in Settings → Pocket ID. A Pocket ID sign-in lasts at most 24 hours, so someone removed in Pocket ID is out by the next day.",
    ],
  },
  {
    version: "0.6.1", date: "2026-12-03", title: "Waits its turn in Ollama",
    summary: "No more “Ollama isn't answering” while another app uses it.",
    items: [
      "“Suggest from the photo” no longer fails with “Ollama isn't answering” when Ollama is busy with another app (like CV Matcher's job feed): it waits its turn, however long that takes, and the countdown keeps going.",
    ],
  },
  {
    version: "0.6.0", date: "2026-12-03", title: "Which models read photos",
    summary: "Text-only models are marked, with a clear message.",
    items: [
      "Settings → AI checks each model in Ollama and shows which ones read photos. Text-only models, like mistral, are marked “Only reads text” and listed last, without a Use button.",
      "Choosing a text-only model for “Suggest from the photo” now says plainly that it can't read photos and names one that can, instead of Ollama's “Multimodal data provided…”.",
    ],
  },
  {
    version: "0.5.0", date: "2026-12-02", title: "People and admins",
    summary: "Several people, each with their own data, approved by an admin.",
    items: [
      "Several people can use the app: on the sign-in page anyone can ask for an account, and an admin approves or turns it down in Settings → People. Admins can also switch requests off.",
      "Admins and regular users: the first account is the admin. Admins add people, make others admin, turn accounts off or on, set new passwords and look after the settings that are the same for everyone.",
      "Each person has their own collections and sees only those. What was already in the app now belongs to the first account.",
      "Lost your password and your recovery codes? The Umbrel's owner can still get in: the app gives a folder name to create in its data folder with Umbrel's Files app, then you choose a new password.",
      "AI settings are for admins.",
      "The AI model list shows every model installed in Ollama, also ones added later or by another app.",
    ],
  },
  {
    version: "0.4.0", date: "2026-12-02", title: "Your cataloguing prompt, a gallery view",
    summary: "A full identification report from your prompt, photos like a phone gallery, and a photo viewer.",
    items: [
      "“Suggest from the photo” uses your new cataloguing prompt word for word: identification, country of origin, value with sold and asking prices, rarity on your scale, confidence and sources, with the description in English and Portuguese.",
      "With Claude, the AI searches the web for the item (when your Anthropic account allows it); a local model answers from the photos.",
      "“Use it” fills in the name, both descriptions, rarity, value, tags and the collection's Country field, and keeps the full report with the item (AI report, with clickable sources).",
      "Rarity uses your scale: Common, Uncommon, Rare, Very rare, Extremely rare, Unknown (items rated Scarce or Unique keep their rating).",
      "Photos view like a phone gallery: square photos edge to edge, grouped by month, the number of photos on items with several, the name on hover.",
      "Tap a photo while editing an item to see it full screen; swipe or use the arrows for the others.",
    ],
  },
  {
    version: "0.3.1", date: "2026-12-02", title: "Steadier through connection drops",
    summary: "Short connection drops no longer stop things.",
    items: [
      "“Suggest from the photo” keeps waiting through short connection drops (Wi-Fi, the tunnel, a phone locking) and shows the suggestion when the connection is back. Before, one dropped check stopped the wait with “Failed to fetch”, although the AI had finished on your Umbrel.",
      "A lost connection now says so plainly (“Can't reach the app right now…”) instead of “Failed to fetch”, the same in every app.",
    ],
  },
  {
    version: "0.3.0", date: "2026-12-02", title: "Rarity, your own fields and columns",
    summary: "Rarity and value per item, fields and columns per collection, and a sharper AI.",
    items: [
      "Rarity (from Common to Unique) and an estimated value for every item.",
      "Each collection can have its own fields (e.g. Country, Year, Series), shown in the item form.",
      "List view → Columns: choose which columns the table shows and in what order, per collection.",
      "“Suggest from the photo” uses your cataloguing prompt, looks at up to 4 photos of the item, and suggests a name, description, rarity and value range; “Use it” fills them in.",
      "Fixed: editing part of an item could reset fields that weren't sent (the app itself always sent the whole form).",
      "Forms line up: a hint under one field no longer pushes the fields next to it down, and buttons in a form sit level with the boxes (the same in every app).",
      "Settings → delete everything: a short label (Type DELETE to confirm) with what it removes underneath, instead of a sentence that wrapped.",
    ],
  },
  {
    version: "0.2.0", date: "2026-12-02", title: "AI countdown",
    summary: "“Suggest from the photo” shows about how long is left.",
    items: [
      "AI waits count down: instead of a stopwatch of how long it has been running, you see about how long is left, worked out from how long the last runs took (the same in every app).",
      "“Suggest from the photo” starts from a sensible guess (about 1.5 min with a local model, 15 s with Claude) and learns from your own runs.",
    ],
  },
  {
    version: "0.1.3", date: "2026-12-02", title: "AI on the processor",
    summary: "Suggestions work on Umbrels without a usable graphics chip.",
    items: [
      "“Suggest from the photo” works on Umbrels whose graphics chip Ollama can't use (“Unsupported device”): the model now runs on the processor.",
    ],
  },
  {
    version: "0.1.2", date: "2026-12-02", title: "AI suggestions fixed",
    summary: "Suggest from the photo works with slow local models.",
    items: [
      "“Suggest from the photo” no longer fails with “Request failed (502)”: a local model often needs more than two minutes, and the request was cut off. The AI now works in the background and the suggestion appears when it's ready, also through your tunnel.",
    ],
  },
  {
    version: "0.1.1", date: "2026-12-01", title: "Small fixes",
    summary: "Portuguese texts and dates.",
    items: [
      "Dates in Settings and the activity log use Portuguese month names when Portuguese is chosen.",
      "A missing Portuguese text in Settings → Security is translated.",
    ],
  },
  {
    version: "0.1.0", date: "2026-12-01", title: "Your collections, with photos",
    summary: "A catalogue for your pins, lanyards, coins and anything else you collect, with photos, details, a wishlist and AI descriptions.",
    items: [
      "Collections shown as covers of their latest items; inside, items as photo cards or a list, with search, tags and order.",
      "Each item: photos (the first is the cover), description, tags, when and how you got it, price, condition and where it's kept.",
      "“Suggest from the photo”: an AI describes the item. Ollama on your Umbrel by default, so photos stay home; Claude if you prefer.",
      "Wishlist of what you're still looking for, and statistics per collection and year.",
      "Português (Portugal) or English (UK); your own sign-in, Public address, export and delete-all.",
    ],
  },
];

export const LATEST = RELEASES[0]!;
const SEEN_KEY = "mycollections-seen-release";
export function hasUnseenRelease(): boolean {
  try { return localStorage.getItem(SEEN_KEY) !== LATEST.version; } catch { return false; }
}
export function markReleasesSeen() {
  try { localStorage.setItem(SEEN_KEY, LATEST.version); } catch { /* private mode */ }
}
