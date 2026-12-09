/** CV Matcher's phone notes (sent through the shared notify.ts): new job feed matches. */
import { defaultNotifyFetch, type Note, type NotifyFetch } from "../notify.js";

/** The fetch the job feed's notes go through (tests swap in a fake). */
let feedFetch: NotifyFetch = defaultNotifyFetch;
export const useNotifyFetch = (f: NotifyFetch) => { feedFetch = f; };
export const notifyFetch = (): NotifyFetch => feedFetch;

/** One note per run and person: the new matches, best first. */
export function matchNote(matches: { title: string; company: string; score: number; cv: string }[], lang: "en" | "pt"): Note {
  const top = [...matches].sort((a, b) => b.score - a.score);
  const first = top[0]!;
  const title = top.length === 1
    ? (lang === "pt" ? `Nova correspondência: ${first.title}` : `New match: ${first.title}`)
    : (lang === "pt" ? `${top.length} novas correspondências` : `${top.length} new matches`);
  const lines = top.slice(0, 8).map((m) => `${m.score}% · ${m.title}${m.company ? ` · ${m.company}` : ""} (${m.cv})`);
  if (top.length > 8) lines.push(lang === "pt" ? `e mais ${top.length - 8} no feed de vagas` : `and ${top.length - 8} more in the job feed`);
  return { title: title.slice(0, 200), message: lines.join("\n"), tags: ["briefcase"], priority: 3 };
}
