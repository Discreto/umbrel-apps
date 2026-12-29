import "./styles/globals.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { addTranslations } from "./lib/i18n";
import { PT } from "./lib/pt";

addTranslations(PT);
if ("serviceWorker" in navigator && import.meta.env.PROD) void navigator.serviceWorker.register("/sw.js").catch(() => { /* not on a secure address: the app works, without offline use */ });

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
