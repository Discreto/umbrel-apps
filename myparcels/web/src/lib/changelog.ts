/** What's new lists only what a person would notice: new or removed features and fixes they'd feel.
 *  A patch release (x.y.1, x.y.2…) adds its notes to its x.y entry and moves that entry's version and date to it;
 *  it gets no entry of its own. Leave out alignment, wording, AI/Ollama internals and "the same in every app" polish:
 *  those stay in CHANGELOG.md / the commit. */
/** Release notes shown in What's new (newest first). Keep CHANGELOG.md in step. */
export interface Release { version: string; date: string; title: string; summary: string; items: string[] }

export const RELEASES: Release[] = [
  {
    version: "1.6.0", date: "2027-01-01", title: "Your keys in one place",
    summary: "With the new app MyKeys, you add a key once for all your apps.",
    items: [
      "Keys you saved here show up in MyKeys. Confirm them there and nothing else changes.",
      "Without MyKeys, you add keys here as before.",
    ],
  },
  {
    version: "1.5.0", date: "2026-12-27", title: "A new look",
    summary: "The same look as MyTrips: a menu at the top, round cards and large covers.",
    items: [
      "The start screen opens with the package that arrives next as a large cover, then your figures and the rest.",
      "The menu is at the top, and on a phone at the bottom with a + to add something. Language, light or dark, Settings and Sign out are under your initial.",
    ],
  },
  {
    version: "1.4.1", date: "2026-12-27", title: "See it first, then Edit",
    summary: "A package's details are shown first; Edit shows the fields.",
    items: [
      "A package shows what it is, the shop, carrier, tracking number and your postcode as text. Edit shows the fields, with Save, Cancel and Delete.",
      "Install MyParcels on your phone: in Chrome on Android, open the ⋮ menu and choose Install app (or Add to home screen). It opens full screen, with its own icon.",
    ],
  },
  {
    version: "1.3.1", date: "2026-12-11", title: "Simpler Settings",
    summary: "Settings is split into four tabs: General, Connections, Account and Data.",
    items: [
      "Settings has four tabs: General for what the app does, Connections for APIs, Pocket ID and the public address, Account for your password, devices and people, and Data for the activity log and your data.",
      "Signed-in devices fold into one line with how many there are; open it to see the list.",
      "The activity log has its own section under Data and shows 10 events at a time.",
    ],
  },
  {
    version: "1.2.1", date: "2026-12-09", title: "APIs",
    summary: "Your tracking keys under Settings → APIs.",
    items: [
      "Settings → APIs: the pkge.net and 17TRACK keys in one list, the same as in the other apps. A new key is still checked with the service before it is saved.",
      "Tracking service now only chooses which of your services is used.",
    ],
  },
  {
    version: "1.1.0", date: "2026-12-09", title: "Notifications with ntfy only",
    summary: "Phone notifications now go through the ntfy app only.",
    items: [
      "Home Assistant is no longer offered for notifications, and a webhook you had saved is removed. Notifications through the ntfy app work as before.",
    ],
  },
  {
    version: "1.0.0", date: "2026-12-09", title: "Version 1.0",
    summary: "A shorter What's new, and version 1.0.",
    items: [
      "What's new is shorter: one entry per version, with only the changes you'll notice.",
      "Version 1.0: from now on, a new feature raises the middle number (1.1, 1.2…) and a fix the last one (1.0.1).",
    ],
  },
  {
    version: "0.11.0", date: "2026-12-05", title: "Sign in with Pocket ID",
    summary: "Sign in with a passkey through Pocket ID, your own sign-in server.",
    items: [
      "Sign in with Pocket ID: one passkey (Face ID, fingerprint or your phone) through your own Pocket ID server opens the app. Your account, role and data here stay as they are, and your password keeps working.",
      "Link your Pocket ID once in Settings → Pocket ID, or on the sign-in page by entering your password once. Accounts are never matched by name or email.",
      "Someone new can sign in with Pocket ID and ask for an account; an admin approves it in Settings → People, as before. People who only use Pocket ID confirm critical actions with their passkey.",
      "Admins connect the app to Pocket ID in Settings → Pocket ID. A Pocket ID sign-in lasts at most 24 hours, so someone removed in Pocket ID is out by the next day.",
    ],
  },
  {
    version: "0.10.0", date: "2026-12-03", title: "Postcode with country",
    summary: "Postcodes from any country, for carriers that need them.",
    items: [
      "The postcode now takes the country code too, the way the tracking service asks for it: NL-1234AB, FR-75001, GB-SW1A 1AA. A Dutch postcode on its own still works and gets NL- added.",
    ],
  },
  {
    version: "0.9.0", date: "2026-12-03", title: "Carrier sent along",
    summary: "Packages the service couldn't place now get their carrier.",
    items: [
      "Packages the tracking service couldn't place (“Carrier cannot be detected”) are now sent with their carrier. The carrier you enter under Details goes along from the start; without one, the app tries the carrier the number looks like (PostNL, DHL).",
      "Changing the carrier under Details registers the package again with that carrier straight away.",
    ],
  },
  {
    version: "0.8.1", date: "2026-12-03", title: "People and admins",
    summary: "Several people, each with their own data, approved by an admin.",
    items: [
      "Several people can use the app: on the sign-in page anyone can ask for an account, and an admin approves or turns it down in Settings → People. Admins can also switch requests off.",
      "Admins and regular users: the first account is the admin. Admins add people, make others admin, turn accounts off or on, set new passwords and look after the settings that are the same for everyone.",
      "Each person has their own packages and sees only those. What was already in the app now belongs to the first account.",
      "Lost your password and your recovery codes? The Umbrel's owner can still get in: the app gives a folder name to create in its data folder with Umbrel's Files app, then you choose a new password.",
    ],
  },
  {
    version: "0.7.3", date: "2026-12-02", title: "Updates that keep coming",
    summary: "Packages no longer get stuck: placeholder answers are ignored and news is read sooner.",
    items: [
      "Faster news: after asking pkge.net to refresh, the app reads the result 15 minutes later instead of at the next regular check, hours later.",
      "When the carrier's latest update says “delivered” (also “bezorgd”, “zugestellt”, “entregue” and more) the package shows as delivered, even if pkge.net's own status lags behind.",
      "A postcode added or corrected after the package was added now reaches pkge.net: the package is added again with it. Before, it was only kept in MyParcels, and PostNL shares nothing without it.",
    ],
  },
  {
    version: "0.6.0", date: "2026-12-02", title: "Updates fixed, notifications, carrier links",
    summary: "Packages update again, and you can hear about them on your phone.",
    items: [
      "Phone notifications when a package is on its way, out for delivery, ready to pick up, delivered or has a problem: with the ntfy app, and/or Home Assistant (a webhook automation sends it to the Home Assistant app).",
      "Name the carrier yourself when it isn't recognised (when adding, or on the package).",
      "“Track at …” opens the carrier's own tracking page for the package (PostNL, DHL eCommerce, DHL Express, DPD, GLS, UPS, FedEx, Amazon and more; others via 17TRACK).",
    ],
  },
  {
    version: "0.5.0", date: "2026-12-01", title: "Portuguese",
    summary: "MyParcels now speaks Portuguese (Portugal) as well as English.",
    items: [
      "Português (Portugal) or English (UK): the EN/PT button in the menu and on the sign-in screen.",
    ],
  },
  {
    version: "0.4.0", date: "2026-11-30", title: "Carrier logos",
    summary: "Each package shows its carrier's logo: PostNL, DHL, DPD, UPS, GLS and about 25 more.",
    items: [
      "Logos appear on your packages, on a package's page and in the archive.",
    ],
  },
  {
    version: "0.3.0", date: "2026-11-30", title: "Track with pkge.net",
    summary: "MyParcels now works with pkge.net (free plan: 50 packages a month), next to 17TRACK. Pick your service in Settings.",
    items: [
      "Settings → Tracking service: choose pkge.net or 17TRACK and paste its API key; it's checked before it's saved.",
      "pkge.net recognises the carrier (PostNL, DHL and many more) and uses your postcode for PostNL.",
    ],
  },
  {
    version: "0.2.1", date: "2026-11-30", title: "Open the app through your own address",
    summary: "Settings → Public address: enter the address you publish the app at (for example a Cloudflare tunnel) and opening the app from Umbrel takes you there.",
    items: [
      "Settings → Public address: enter your https address, e.g. https://app.yourdomain.com.",
      "With the option on, opening the app from Umbrel or another local link goes to that address.",
      "If the tunnel is ever down, add ?local to the local address to stay on your network.",
    ],
  },
  {
    version: "0.1.0", date: "2026-11-30", title: "Follow your packages",
    summary: "Add a tracking number and MyParcels follows the package for you, with PostNL, DHL and many other carriers through 17TRACK.",
    items: [
      "Add a package with its tracking number, a name and the shop. PostNL and DHL numbers are recognised.",
      "Packages are grouped: arriving today, needs attention, on the way, waiting for the first scan and delivered.",
      "Open a package to see every tracking update in order.",
      "Packages are checked automatically every few hours.",
      "When a package is delivered, confirm you received it and it moves to the archive.",
    ],
  },
];

export const LATEST = RELEASES[0]!;
const SEEN_KEY = "myparcels-seen-release";
export function hasUnseenRelease(): boolean {
  try { return localStorage.getItem(SEEN_KEY) !== LATEST.version; } catch { return false; }
}
export function markReleasesSeen() {
  try { localStorage.setItem(SEEN_KEY, LATEST.version); } catch { /* private mode */ }
}
