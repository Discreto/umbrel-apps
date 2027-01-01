/** How the stage looks on this device: a phone on a stand and a TV across the room need different sizes. */
import { useState } from "react";
import { APP } from "@/app.config";
import { isInstrument, type Instrument } from "./instruments";

export const THEMES = {
  gold: { name: "Gold", bg: "#0a0a0b", now: "#fde68a", next: "#c4c4cc", later: "#7d7d88", past: "#45454d", ui: "#a1a1aa" },
  white: { name: "White", bg: "#000000", now: "#ffffff", next: "#b4b4bd", later: "#74747e", past: "#3f3f46", ui: "#a1a1aa" },
  paper: { name: "Light", bg: "#ffffff", now: "#0a0a0b", next: "#55555e", later: "#8c8c96", past: "#cdcdd4", ui: "#63636b" },
} as const;
export interface StageSettings { size: number; theme: keyof typeof THEMES; font: "sans" | "serif"; center: boolean; loose: boolean; mirror: boolean; chords: boolean; /** whose chords to show */ instrument: Instrument; /** play the song's own file along */ sound: boolean; /** show each line this many ms before it is sung */ early: number }
const KEY = `${APP.id}-stage`;
const DEFAULTS: StageSettings = { size: 1, theme: "gold", font: "sans", center: false, loose: false, mirror: false, chords: false, instrument: "guitar", sound: true, early: 500 };
export const SIZE = { min: 0.6, max: 2.2, step: 0.1 };
export const EARLY = [0, 300, 500, 1000, 2000];

function read(): StageSettings {
  try {
    const s = { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<StageSettings>) };
    return { ...s, size: Math.min(SIZE.max, Math.max(SIZE.min, Number(s.size) || 1)), theme: s.theme in THEMES ? s.theme : "gold", instrument: isInstrument(s.instrument) ? s.instrument : "guitar", early: EARLY.includes(s.early) ? s.early : 500 };
  } catch { return DEFAULTS; }
}
export function useStageSettings(): [StageSettings, (patch: Partial<StageSettings>) => void] {
  const [s, setS] = useState(read);
  return [s, (patch) => setS((old) => { const next = { ...old, ...patch }; try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* private mode */ } return next; })];
}
