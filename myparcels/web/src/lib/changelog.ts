/** Release notes shown in What's new (newest first). Keep CHANGELOG.md in step. */
export interface Release { version: string; date: string; title: string; summary: string; items: string[] }

export const RELEASES: Release[] = [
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
      "Packages refused with “The 'param' field is required” now say plainly that the carrier needs the country and postcode, and where to add them. Saving them under Details sends the package again straight away.",
    ],
  },
  {
    version: "0.9.0", date: "2026-12-03", title: "Carrier sent along",
    summary: "Packages the service couldn't place now get their carrier.",
    items: [
      "Packages the tracking service couldn't place (“Carrier cannot be detected”) are now sent with their carrier. The carrier you enter under Details goes along from the start; without one, the app tries the carrier the number looks like (PostNL, DHL).",
      "Changing the carrier under Details registers the package again with that carrier straight away.",
      "If the carrier still can't be worked out, the package says so plainly and asks you to enter it under Details.",
    ],
  },
  {
    version: "0.8.1", date: "2026-12-03", title: "Clearer check message",
    summary: "Checking a package says what went wrong.",
    items: [
      "“Check now” on a package shows what the tracking service answered (for example that it needs the postcode, or has no news yet) instead of “Something went wrong”, and the page refreshes with what was found.",
    ],
  },
  {
    version: "0.8.0", date: "2026-12-02", title: "People and admins",
    summary: "Several people, each with their own data, approved by an admin.",
    items: [
      "Several people can use the app: on the sign-in page anyone can ask for an account, and an admin approves or turns it down in Settings → People. Admins can also switch requests off.",
      "Admins and regular users: the first account is the admin. Admins add people, make others admin, turn accounts off or on, set new passwords and look after the settings that are the same for everyone.",
      "Each person has their own packages and sees only those. What was already in the app now belongs to the first account.",
      "Lost your password and your recovery codes? The Umbrel's owner can still get in: the app gives a folder name to create in its data folder with Umbrel's Files app, then you choose a new password.",
      "The tracking service, its key and how often packages are checked are for admins; notifications are set per person and go to whoever follows the package.",
    ],
  },
  {
    version: "0.7.3", date: "2026-12-02", title: "Steadier through connection drops",
    summary: "Short connection drops no longer stop things.",
    items: [
      "A lost connection now says so plainly (“Can't reach the app right now…”) instead of “Failed to fetch”, the same in every app.",
    ],
  },
  {
    version: "0.7.2", date: "2026-12-02", title: "Tidier forms",
    summary: "Forms line up in every app.",
    items: [
      "Forms line up: a hint under one field no longer pushes the fields next to it down, and buttons in a form sit level with the boxes (the same in every app).",
      "Settings → delete everything: a short label (Type DELETE to confirm) with what it removes underneath, instead of a sentence that wrapped.",
    ],
  },
  {
    version: "0.7.1", date: "2026-12-02", title: "Postcode reaches the tracking service",
    summary: "A postcode added later now counts, and silent packages explain themselves.",
    items: [
      "A postcode added or corrected after the package was added now reaches pkge.net: the package is added again with it. Before, it was only kept in MyParcels, and PostNL shares nothing without it.",
      "When the carrier hasn't sent anything for a few hours, the package says so and what usually helps (the postcode for PostNL, checking the number and carrier, or the carrier's own tracking page).",
      "The tracking service's answer now names the carrier it asked, and when a refresh is possible again is shown in full.",
    ],
  },
  {
    version: "0.7.0", date: "2026-12-02", title: "Updates that keep coming",
    summary: "Packages no longer get stuck: placeholder answers are ignored and news is read sooner.",
    items: [
      "Packages update again (for real this time): while pkge.net refreshes a package it answers “status −1” with a placeholder checkpoint, and the app took that for news, replacing what it knew. It now ignores the placeholder and keeps the last real status.",
      "Faster news: after asking pkge.net to refresh, the app reads the result 15 minutes later instead of at the next regular check, hours later.",
      "When the carrier's latest update says “delivered” (also “bezorgd”, “zugestellt”, “entregue” and more) the package shows as delivered, even if pkge.net's own status lags behind.",
      "Each package shows the tracking service's last answer, and each check is written to the app's log, so a package that doesn't move can be explained.",
    ],
  },
  {
    version: "0.6.0", date: "2026-12-02", title: "Updates fixed, notifications, carrier links",
    summary: "Packages update again, and you can hear about them on your phone.",
    items: [
      "Packages update again: the app asked pkge.net to refresh and read the answer straight away, while the refresh was still running, so it kept seeing “being updated”. Now it reads the finished result first, and never replaces what it knew with “being updated”.",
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
      "The side panel folds away with « and comes back with »; one scrollbar only; the same flags in every app.",
    ],
  },
  {
    version: "0.4.0", date: "2026-11-30", title: "Carrier logos",
    summary: "Each package shows its carrier's logo: PostNL, DHL, DPD, UPS, GLS and about 25 more.",
    items: [
      "The logo is the carrier's own website icon, downloaded once by your Umbrel and kept there.",
      "Carriers without a known logo show their initials.",
      "Logos appear on your packages, on a package's page and in the archive.",
    ],
  },
  {
    version: "0.3.0", date: "2026-11-30", title: "Track with pkge.net",
    summary: "MyParcels now works with pkge.net (free plan: 50 packages a month), next to 17TRACK. Pick your service in Settings.",
    items: [
      "Settings → Tracking service: choose pkge.net or 17TRACK and paste its API key; it's checked before it's saved.",
      "pkge.net recognises the carrier (PostNL, DHL and many more) and uses your postcode for PostNL.",
      "Clear messages when the carrier can't be recognised or the plan's monthly limit is reached.",
      "\"I received it\" also removes the package from pkge.net.",
    ],
  },
  {
    version: "0.2.1", date: "2026-11-30", title: "Simpler account creation",
    summary: "Creating the account asks only for a username and password, the same as your other apps.",
    items: ["The \"Your name\" field is gone."],
  },
  {
    version: "0.2.0", date: "2026-11-30", title: "Open the app through your own address",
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
