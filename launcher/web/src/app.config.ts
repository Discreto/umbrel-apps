/** This app's identity for the shared UI kit (src/components/kit, src/components/ui, src/styles/theme.css).
 *  The kit is the same in every app of the umbrel-apps store; only this file differs. */
import iconUrl from "./assets/icon.svg";

export const APP = {
  /** Prefix for this app's browser storage keys (theme, sidebar, seen release). */
  id: "launcher",
  /** Used in file names the app offers for download. */
  slug: "launcher",
  name: "Launcher",
  icon: iconUrl,
  /** Shown under the sign-in card. */
  footnote: "One place to open all your apps, from anywhere.",
  /** Under "Create your account" at first run. */
  setupNote: "This account protects your launcher, even when someone reaches it without your Umbrel login.",
  /** The app's folder in Umbrel's Files app (Apps → this → data), for the owner password reset. */
  dataFolder: "umbrel-apps-launcher",
};
