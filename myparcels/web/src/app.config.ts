/** This app's identity for the shared UI kit (src/components/kit, src/components/ui, src/styles/theme.css).
 *  The kit is the same in every app of the umbrel-apps store; only this file differs. */
import iconUrl from "./assets/icon.svg";

export const APP = {
  /** Prefix for this app's browser storage keys (theme, sidebar, seen release). */
  id: "myparcels",
  /** Used in file names the app offers for download. */
  slug: "myparcels",
  name: "MyParcels",
  icon: iconUrl,
  /** Shown under the sign-in card. */
  footnote: "Your packages stay on your Umbrel. Only tracking numbers are sent to your tracking service.",
  /** Under "Create your account" at first run. */
  setupNote: "This account protects your packages, even when someone reaches the app without your Umbrel login.",
  /** The app's folder in Umbrel's Files app (Apps → this → data), for the owner password reset. */
  dataFolder: "umbrel-apps-myparcels",
};
