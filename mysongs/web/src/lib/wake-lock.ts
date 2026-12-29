/** Keeps the screen on while a screen is shown. The browser drops the lock when the app goes to the background, so
 *  it is asked for again on return. Only works on a secure address (https). */
import { useEffect } from "react";

export function useWakeLock() {
  useEffect(() => {
    let lock: WakeLockSentinel | null = null, gone = false;
    const get = async () => {
      if (document.visibilityState !== "visible" || (lock && !lock.released)) return;
      try { const l = await navigator.wakeLock?.request("screen"); if (gone) void l?.release(); else lock = l ?? null; } catch { /* battery saver, or not allowed: the stage still works */ }
    };
    void get();
    document.addEventListener("visibilitychange", get);
    document.addEventListener("pointerup", get);
    return () => { gone = true; document.removeEventListener("visibilitychange", get); document.removeEventListener("pointerup", get); void lock?.release().catch(() => undefined); };
  }, []);
}
export const canKeepOn = () => window.isSecureContext && "wakeLock" in navigator;

/** What a key press means on stage. Page-turner pedals are Bluetooth keyboards sending arrows, Page Up/Down, Space or Enter. */
export function stageKey(e: KeyboardEvent): "next" | "back" | "pause" | "menu" | null {
  if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return null;
  switch (e.key) {
    case "ArrowRight": case "ArrowDown": case "PageDown": case "Enter": return "next";
    case "ArrowLeft": case "ArrowUp": case "PageUp": return "back";
    case " ": return "pause";
    case "Escape": return "menu";
    default: return null;
  }
}
