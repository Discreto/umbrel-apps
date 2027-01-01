import "./styles/globals.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { addTranslations } from "./lib/i18n";
import { PT } from "./lib/pt";

addTranslations(PT);

// keeps the app itself on the device, so saved copies open without internet; only on https (elsewhere the app just works online)
if ("serviceWorker" in navigator && import.meta.env.PROD) void navigator.serviceWorker.register("/sw.js").catch(() => undefined);

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
