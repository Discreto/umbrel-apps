/**
 * The AI's report, shown as formatted text. The model's markdown is untrusted [LLM05]: this reads only
 * headings, bold, bullet and numbered lists and links, and builds React elements from them (text is always
 * escaped, no HTML is ever inserted). Links open only for http(s) addresses, in a new tab, without a referrer.
 */
import { Fragment, type ReactNode } from "react";
import { reportLinePt } from "../lib/report-pt.js";

const safeUrl = (u: string) => { try { const x = new URL(u); return x.protocol === "https:" || x.protocol === "http:" ? x.href : null; } catch { return null; } };

/**
 * Bold (**x**), links ([x](url)) and bare addresses inside one line. A plain left-to-right scan (no regular
 * expression over the model's text, so no backtracking on a hostile answer); every part is bounded in length.
 */
function inline(text: string, key: string): ReactNode[] {
  const out: ReactNode[] = [];
  let plain = "", n = 0, i = 0;
  const flush = () => { if (plain) { out.push(plain); plain = ""; } };
  const link = (label: string, url: string) => { flush(); const href = safeUrl(url); const k = `${key}-${n++}`;
    out.push(href ? <a key={k} href={href} target="_blank" rel="noopener noreferrer nofollow" className="break-all text-primary underline underline-offset-2">{label}</a> : <Fragment key={k}>{label}</Fragment>); };
  while (i < text.length) {
    if (text.startsWith("**", i)) {
      const end = text.slice(i + 2, i + 300).indexOf("**") + i + 2; // a bounded window: never a scan to the end
      if (end > i + 2) { flush(); out.push(<strong key={`${key}-${n++}`} className="font-medium text-foreground">{text.slice(i + 2, end)}</strong>); i = end + 2; continue; }
    }
    if (text[i] === "[") {
      const w = text.slice(i + 1, i + 202).indexOf("](");
      const close = w < 0 ? -1 : i + 1 + w;
      const u = close < 0 ? -1 : text.slice(close + 2, close + 502).indexOf(")");
      const endUrl = u < 0 ? -1 : close + 2 + u;
      if (close > i + 1 && endUrl > close + 2 && !text.slice(close + 2, endUrl).includes(" ")) {
        link(text.slice(i + 1, close), text.slice(close + 2, endUrl)); i = endUrl + 1; continue;
      }
    }
    if (text.startsWith("http://", i) || text.startsWith("https://", i)) {
      let j = i; while (j < text.length && j - i < 500 && text[j] !== " " && text[j] !== ")") j++;
      link(text.slice(i, j), text.slice(i, j)); i = j; continue;
    }
    plain += text[i]; i++;
  }
  flush();
  return out;
}

/** pt: the app is in Portuguese; dictionary: the app's translations (i18n translateShown), for the reasons with numbers. */
export function Report({ text, pt = false, dictionary }: { text: string; pt?: boolean; dictionary?: (s: string) => string | null }) {
  const blocks: ReactNode[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  const flush = () => { if (!list) return; const L = list.ordered ? "ol" : "ul"; const k = `l${blocks.length}`;
    blocks.push(<L key={k} className={`ml-5 flex flex-col gap-0.5 ${list.ordered ? "list-decimal" : "list-disc"}`}>{list.items.map((it, n) => <li key={n}>{inline(it, `${k}-${n}`)}</li>)}</L>); list = null; };
  // in Portuguese, the report's fixed parts are put into Portuguese line by line (lib/report-pt.ts)
  for (const raw0 of text.split("\n")) {
    const raw = pt ? reportLinePt(raw0, dictionary) : raw0;
    const line = raw.trimEnd();
    const h = line.match(/^#{1,4}\s+(.*)/), b = line.match(/^\s*[-*]\s+(.*)/), o = line.match(/^\s*\d+[.)]\s+(.*)/);
    if (h) { flush(); blocks.push(<h4 key={`h${blocks.length}`} className="mt-3 text-sm font-medium text-foreground first:mt-0">{h[1]!.replace(/\*\*/g, "")}</h4>); }
    else if (b || o) { const ordered = !!o; if (list && list.ordered !== ordered) flush(); list ??= { ordered, items: [] }; list.items.push((b ?? o)![1]!); }
    else if (!line.trim()) flush();
    else { flush(); blocks.push(<p key={`p${blocks.length}`}>{inline(line, `p${blocks.length}`)}</p>); }
  }
  flush();
  return <div translate="no" className="flex flex-col gap-1.5 text-sm leading-relaxed text-muted-foreground">{blocks}</div>;
}
