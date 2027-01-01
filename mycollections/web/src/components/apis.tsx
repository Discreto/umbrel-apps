/** Settings → APIs: the outside services MyCollections can use (the kit's APIs menu with this app's catalog).
 *  The server keeps the list of what it supports (server/src/apis.ts); this is the same list with its texts. */
import { useCallback, useEffect, useState } from "react";
import { ApiMenu, type ApiDef, type MyKeysInfo } from "@/components/kit/apis";
import { api, errorText } from "@/lib/api";
import { notify } from "@/lib/toast";

export type ApiState = Record<string, { keySet: boolean; keyHint: string; shared?: boolean }>;
export type SearchProvider = "none" | "tavily" | "rapidapi" | "brave" | "serper" | "searxng";

export const CATALOG: ApiDef[] = [
  { id: "anthropic", name: "Anthropic (Claude)", group: "AI", placeholder: "sk-ant-…", link: "https://console.anthropic.com/settings/keys",
    what: "Claude reads the photos and writes the suggested descriptions, when you choose Claude in Settings → AI. The photos go to Anthropic.",
    how: "console.anthropic.com → API keys." },
  { id: "gemini", name: "Google Gemini", group: "AI", placeholder: "AQ.… or AIza…", link: "https://aistudio.google.com/apikey",
    what: "Gemini reads the photos and writes the suggested descriptions, when you choose Gemini in Settings → AI. Fast, and its answers keep to a fixed form. The photos go to Google.",
    how: "aistudio.google.com → Get API key → Create API key. There is a free tier with daily limits." },
  { id: "tavily", name: "Tavily", group: "Web search", placeholder: "tvly-…", link: "https://app.tavily.com",
    what: "Searches the web for the research behind “Suggest from the photo” and sends each page's text with the results, so research is quickest.",
    how: "Free at tavily.com: 1,000 searches a month, up to 3 per suggestion." },
  { id: "rapidapi", name: "Real-Time Web Search (RapidAPI)", group: "Web search", link: "https://rapidapi.com/letscrape-6bRBa3QguO5/api/real-time-web-search",
    what: "Google results through RapidAPI (by OpenWeb Ninja). The app then reads the pages itself. One RapidAPI key works for every API you subscribe to there.",
    how: "Subscribe to Real-Time Web Search on rapidapi.com (there is a free plan), then copy your X-RapidAPI-Key." },
  { id: "brave", name: "Brave Search", group: "Web search", link: "https://api-dashboard.search.brave.com",
    what: "Brave's own web index, independent of Google and Bing. The app then reads the pages itself.",
    how: "api-dashboard.search.brave.com → API keys. Each month includes free credit." },
  { id: "serper", name: "Serper", group: "Web search", link: "https://serper.dev",
    what: "Google results, quick and low-cost. The app then reads the pages itself.",
    how: "Sign up at serper.dev and copy the API key (free searches to start)." },
  { id: "googlelens", name: "Google Lens (SerpApi)", group: "Image search", link: "https://serpapi.com/manage-api-key",
    what: "Google Lens finds the shops, catalogues and pages that show the same item as your photo, with their prices. “Suggest from the photo” then reads those pages, for every collection. The cover photo, made smaller, goes to SerpApi and Google, once per suggestion. When both image searches are set up, Google Lens is tried first.",
    how: "Sign up at serpapi.com (free plan: 250 searches a month), then copy your Private API Key from serpapi.com → Api Key." },
  { id: "googlevision", name: "Google Cloud Vision (image search)", group: "Image search", placeholder: "AIza…", link: "https://console.cloud.google.com/apis/library/vision.googleapis.com",
    what: "Finds the web pages that show the same picture as your item, like Google Lens, and what Google thinks it is. “Suggest from the photo” then reads those pages, for every collection. The cover photo goes to Google, once per suggestion.",
    how: "In Google Cloud: enable the Cloud Vision API, then APIs & Services → Credentials → Create API key (restrict it to the Cloud Vision API). The first 1,000 images a month are free." },
];
export const SEARCH_NAME: Record<Exclude<SearchProvider, "none">, string> = { tavily: "Tavily", rapidapi: "RapidAPI", brave: "Brave Search", serper: "Serper", searxng: "SearXNG" };

/** The keys' state, shared by Settings → APIs and the AI card. */
export function useApis() {
  const [apis, setApis] = useState<ApiState | null>(null), [myKeys, setMyKeys] = useState<MyKeysInfo | null>(null);
  const reload = useCallback(() => api<{ apis: ApiState; myKeys: MyKeysInfo }>("GET", "/api/settings/apis").then((r) => { setMyKeys(r.myKeys); setApis(r.apis); }, () => {}), []);
  useEffect(() => { void reload(); }, [reload]);
  return { apis, setApis, reload, myKeys };
}

export function ApiSettings({ apis, setApis, uses, onChange, myKeys }: { myKeys: MyKeysInfo | null; apis: ApiState | null; setApis: (a: ApiState) => void; uses: Record<string, string>; onChange: () => void }) {
  if (!apis) return null;
  const status = Object.fromEntries(Object.entries(apis).map(([id, s]) => [id, { ...s, use: uses[id] }]));
  const call = async (method: "PUT" | "DELETE", id: string, body?: unknown) => {
    try { const r = await api<{ apis: ApiState }>(method, `/api/settings/apis/${encodeURIComponent(id)}`, body); setApis(r.apis); onChange(); notify(method === "PUT" ? "Key saved" : "Key removed"); }
    catch (e) { throw new Error(errorText(e)); }
  };
  return <ApiMenu catalog={CATALOG} status={status} myKeys={myKeys} checks={["rapidapi"]} onCheck={async (id) => { try { await api("POST", `/api/settings/apis/${encodeURIComponent(id)}/check`, {}); } catch (e) { throw new Error(errorText(e)); } }} onSave={(id, key) => call("PUT", id, { key })} onRemove={(id) => call("DELETE", id)}
    description="The outside services MyCollections can use. Keys are stored encrypted on your Umbrel and never shown again." />;
}
