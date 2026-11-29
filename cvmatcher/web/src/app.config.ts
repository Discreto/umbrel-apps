/** This app's identity for the shared UI kit (src/components/kit, src/components/ui, src/styles/theme.css).
 *  The kit is the same in every app of the umbrel-apps store; only this file differs. */
import iconUrl from "./assets/icon.svg";

export const APP = {
  /** Prefix for this app's browser storage keys (theme, sidebar, seen release). */
  id: "cvmatcher",
  /** Used in file names the app offers for download. */
  slug: "cv-matcher",
  name: "CV Matcher",
  icon: iconUrl,
  /** Shown under the sign-in card. */
  footnote: "CVs stay on your Umbrel. With a local Ollama model, nothing leaves it.",
};
