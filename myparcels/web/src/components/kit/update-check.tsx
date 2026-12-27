/** Shared UI kit (same in every umbrel-apps app; MyFinances is the source, see scripts/sync-ui-kit.mjs).
 *  Picks up an update on its own: when the app comes back to the screen (and once on start), it fetches its page
 *  again, bypassing every cache, and compares the script it loads with the one running. When they differ, a newer
 *  version is installed, so it reloads, at most once per version (no loop if a cache still serves the old page). */
import { useEffect } from "react";

const scriptsOf = (doc: Document, base: string) =>
  [...doc.querySelectorAll('script[type="module"][src]')].map((s) => new URL(s.getAttribute("src") ?? "", base).pathname).sort().join(" ");

export function useUpdateCheck() {
  useEffect(() => {
    const running = scriptsOf(document, location.href);
    if (!running || import.meta.env.DEV) return;
    let busy = false;
    const check = async () => {
      if (busy || document.visibilityState !== "visible") return;
      busy = true;
      try {
        // "reload": straight from the server, and the fresh page replaces the cached one for the reload below
        const r = await fetch(location.pathname, { cache: "reload", credentials: "same-origin", headers: { accept: "text/html" } });
        if (!r.ok || !(r.headers.get("content-type") ?? "").includes("text/html")) return;
        const next = scriptsOf(new DOMParser().parseFromString(await r.text(), "text/html"), r.url);
        // no scripts: not the app's page (a sign-in page in front of it), so nothing to compare
        if (!next || next === running) return;
        const key = "update-check-reloaded";
        if (sessionStorage.getItem(key) === next) return;
        sessionStorage.setItem(key, next);
        location.reload();
      } catch { /* offline: try again next time */ } finally { busy = false; }
    };
    void check();
    const onShow = () => void check();
    document.addEventListener("visibilitychange", onShow);
    window.addEventListener("focus", onShow);
    const every = setInterval(onShow, 30 * 60_000);
    return () => { document.removeEventListener("visibilitychange", onShow); window.removeEventListener("focus", onShow); clearInterval(every); };
  }, []);
}
