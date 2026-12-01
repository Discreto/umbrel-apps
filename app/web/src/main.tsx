import "./styles/globals.css";
import { createRoot } from "react-dom/client";
import App from "./App";
import { addTranslations } from "./lib/i18n";
import { PT } from "./lib/pt";

addTranslations(PT);

createRoot(document.getElementById("root")!).render(<App />);

// Installable PWA: cache the app shell so it opens fast and offline (data still needs the Umbrel).
if ("serviceWorker" in navigator && import.meta.env.PROD && !import.meta.env.VITE_PREVIEW) {
  window.addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => {}));
}
