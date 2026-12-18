/** This app's identity for the shared UI kit (src/components/kit, src/components/ui, src/styles/theme.css).
 *  The kit is the same in every app of the umbrel-apps store; only this file differs. */
import iconUrl from "./assets/icon.svg";

export const APP = {
  /** Prefix for this app's browser storage keys (theme, sidebar, seen release). Kept from MyFlights, so the
   *  language, theme and seen release stay after the rename. */
  id: "myflights",
  /** Used in file names the app offers for download. */
  slug: "mytrips",
  name: "MyTrips",
  icon: iconUrl,
  /** Shown under the sign-in card. */
  footnote: "Your trips stay on your Umbrel.",
  /** Under "Create your account" at first run. */
  setupNote: "This account protects your trips, even when someone reaches the app without your Umbrel login.",
  /** The app's folder in Umbrel's Files app (Apps → this → data), for the owner password reset. The Umbrel app id
   *  stays umbrel-apps-myflights so the update keeps everyone's data. */
  dataFolder: "umbrel-apps-myflights",
};
