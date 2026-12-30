/** What the server knows about practising, and waiting for the AI (server/src/jobs.ts). */
import { useEffect, useState } from "react";
import { languageOf, type Explain, type Level } from "@shared/languages";
import { SCENARIOS } from "@shared/scenarios";
import { api, ApiError, request } from "./api";
import { currentLang, t } from "./i18n";

export interface Profile { target: string; level: Level; explain: Explain; dailyGoal: number; about: string; tz: string }
export interface Me { profile: Profile | null; ai: { ready: boolean; provider: "none" | "gemini" | "anthropic" | "ollama"; listens: boolean }; streak: number; today: number; due: number }
export interface Note { wrong: string; right: string; why: string }
export type Correction = { ok: true } | { ok: false; better: string; notes: Note[] };
export interface Message { id: string; who: "me" | "ai"; text: string; translation: string | null; correction: Correction | null; at: number }
export interface Feedback { summary: string; strengths: string[]; improve: string[]; words: { word: string; meaning: string }[]; level: Level }
export interface ChatSummary { id: string; target: string; level: Level; scenario: string; title: string; situation: string; goals: string[]; goalsDone: number[]; finished: boolean; createdAt: number; updatedAt: number; mine: number; mistakes: number }
export interface Chat extends Omit<ChatSummary, "mine" | "mistakes"> { feedback: Feedback | null; messages: Message[] }
export interface Job { id: string; kind: string; state: "running" | "done" | "failed"; seconds: number; expected: number | null; result: unknown; error: { code: string; message: string } | null; queue?: { ahead: number; apps: string[] } | null }
export interface OwnScenario { id: string; title: string; situation: string; aiRole: string; goals: string[] }
export interface Word { id: string; target: string; word: string; meaning: string; example: string; box: number; dueAt: number; createdAt: number }
export interface Progress {
  streak: number; best: number; dailyGoal: number; today: number; days: { day: string; messages: number }[];
  totals: { talks: number; messages: number; checked: number; right: number; words: number; known: number };
  milestones: { kind: "talks" | "complete" | "streak" | "messages" | "known"; goal: number; have: number }[];
  feedback: (Feedback & { id: string; title: string; target: string; own: boolean; at: number })[];
}
export interface ChatPage { chat: Chat; job: Job | null }

export const myZone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; } catch { return "UTC"; } };
export const getMe = () => api<Me>("GET", "/api/me");
export const saveProfile = (p: Profile) => api<{ profile: Profile }>("PUT", "/api/me", p);
export const listChats = (offset = 0) => api<{ chats: ChatSummary[] }>("GET", `/api/chats?limit=100&offset=${offset}`).then((r) => r.chats);
export const startChat = (scenario: string) => api<ChatPage>("POST", "/api/chats", { scenario });

/** A roleplay's texts: the app's own are translated, a person's own never. */
const FIXED = new Set([...SCENARIOS.map((s) => s.id), "free"]);
export const isOwn = (scenario: string) => !FIXED.has(scenario);

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Asks how a job is going until it ends; gives its result or throws what went wrong. A connection that drops is tried again. */
export async function finished(job: Job, onNews: (j: Job) => void = () => {}, gone: () => boolean = () => false): Promise<unknown> {
  let missed = 0;
  for (let n = 0; !gone(); n++) {
    await pause(n < 15 ? 500 : 2000);
    let j: Job;
    try { j = (await api<{ job: Job }>("GET", `/api/jobs/${job.id}`)).job; missed = 0; }
    catch (e) {
      if (e instanceof ApiError && e.status === 404) throw new Error(t("The app was restarted. Try again."));
      if (e instanceof ApiError && e.status === 401) throw e;
      if (++missed > 20) throw e;
      continue;
    }
    onNews(j);
    if (j.state === "failed") throw new Error(t(j.error?.message ?? "Something went wrong. Try again."));
    if (j.state === "done") return j.result;
  }
  return null;
}
/** Starts a job and waits for its result. */
export async function ask<T>(url: string, body?: unknown): Promise<T> { return (await finished((await api<{ job: Job }>("POST", url, body ?? {})).job)) as T; }
export async function listen(chat: string, wav: Blob): Promise<{ text: string; tip: string }> {
  const r = await request("POST", `/api/chats/${chat}/listen`, undefined, { headers: { "content-type": "audio/wav" }, rawBody: wav });
  return (await finished(((await r.json()) as { job: Job }).job)) as { text: string; tip: string };
}

/** The server's message for something that failed, in the chosen language. */
export const said = (e: unknown) => (e instanceof Error ? t(e.message) : t("Something went wrong. Try again."));

export function useMe() {
  const [me, setMe] = useState<Me | null>(null);
  const load = () => getMe().then((m) => {
    setMe(m);
    // someone who travels keeps their own days
    if (m.profile && m.profile.tz !== myZone()) void saveProfile({ ...m.profile, tz: myZone() }).catch(() => undefined);
    return m;
  }, () => null);
  useEffect(() => { void load(); }, []);
  return { me, load };
}

/** A language's name on its own, and inside a sentence (Portuguese writes it without a capital there). */
export const languageName = (id: string) => t(languageOf(id).name);
export const languageInText = (id: string) => (currentLang() === "pt-PT" ? languageName(id).toLowerCase() : languageName(id));
