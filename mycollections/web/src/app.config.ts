/** This app's identity for the shared UI kit (src/components/kit, src/components/ui, src/styles/theme.css).
 *  The kit is the same in every app of the umbrel-apps store; only this file differs. */
import iconUrl from "./assets/icon.svg";

export const APP = {
  /** Prefix for this app's browser storage keys (theme, sidebar, seen release). */
  id: "mycollections",
  /** Used in file names the app offers for download. */
  slug: "mycollections",
  name: "MyCollections",
  icon: iconUrl,
  /** Shown under the sign-in card. */
  footnote: "Your collections stay on your Umbrel.",
  /** Under "Create your account" at first run. */
  setupNote: "This account protects your collections, even when someone reaches the app without your Umbrel login.",
  /** The app's folder in Umbrel's Files app (Apps → this → data), for the owner password reset. */
  dataFolder: "umbrel-apps-mycollections",
};
