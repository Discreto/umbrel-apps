/** Release notes shown in What's new (newest first). Keep CHANGELOG.md in step. */
export interface Release { version: string; date: string; title: string; summary: string; items: string[] }

export const RELEASES: Release[] = [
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
