/**
 * The AI's report, shown as formatted text. The model's markdown is untrusted [LLM05]: this reads only
 * headings, bold, bullet and numbered lists and links, and builds React elements from them (text is always
 * escaped, no HTML is ever inserted). Links open only for http(s) addresses, in a new tab, without a referrer.
 */
import { Fragment, type ReactNode } from "react";

const safeUrl = (u: string) => { try { const x = new URL(u); return x.protocol === "https:" || x.protocol === "http:" ? x.href : null; } catch { return null; } };

/** Bold (**x**), links ([x](url)) and bare addresses inside one line. */
function inline(text: string, key: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /\*\*([^*]+)\*\*|\[([^\]]{1,200})\]\(([^)\s]{1,500})\)|(https?:\/\/[^\s)]{1,500})/g;
  let last = 0, n = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const k = `${key}-${n++}`;
    if (m[1] !== undefined) out.push(<strong key={k} className="font-medium text-foreground">{m[1]}</strong>);
    else { const href = safeUrl(m[3] ?? m[4] ?? ""); const label = m[2] ?? m[4] ?? "";
      out.push(href ? <a key={k} href={href} target="_blank" rel="noopener noreferrer nofollow" className="break-all text-primary underline underline-offset-2">{label}</a> : <Fragment key={k}>{label}</Fragment>); }
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function Report({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  const flush = () => { if (!list) return; const L = list.ordered ? "ol" : "ul"; const k = `l${blocks.length}`;
    blocks.push(<L key={k} className={`ml-5 flex flex-col gap-0.5 ${list.ordered ? "list-decimal" : "list-disc"}`}>{list.items.map((it, n) => <li key={n}>{inline(it, `${k}-${n}`)}</li>)}</L>); list = null; };
  for (const raw of text.split("\n")) {
    const line = raw.trimEnd();
    const h = line.match(/^#{1,4}\s+(.*)/), b = line.match(/^\s*[-*]\s+(.*)/), o = line.match(/^\s*\d+[.)]\s+(.*)/);
    if (h) { flush(); blocks.push(<h4 key={`h${blocks.length}`} className="mt-3 text-sm font-medium text-foreground first:mt-0">{h[1]!.replace(/\*\*/g, "")}</h4>); }
    else if (b || o) { const ordered = !!o; if (list && list.ordered !== ordered) flush(); list ??= { ordered, items: [] }; list.items.push((b ?? o)![1]!); }
    else if (!line.trim()) flush();
    else { flush(); blocks.push(<p key={`p${blocks.length}`}>{inline(line, `p${blocks.length}`)}</p>); }
  }
  flush();
  return <div className="flex flex-col gap-1.5 text-sm leading-relaxed text-muted-foreground">{blocks}</div>;
}
