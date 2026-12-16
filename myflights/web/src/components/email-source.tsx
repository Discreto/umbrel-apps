/** The forwarded e-mail behind a flight: its text (shown as plain text), the attachments and the original to save. */
import { Download, FileText, Mail, Paperclip } from "lucide-react";
import { useEffect, useState } from "react";
import { ErrorText, FormPanel, Loading } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { api, errorText } from "@/lib/api";
import { fmtDate } from "@/lib/format";
import { locale, t } from "@/lib/i18n";

interface Source { subject: string; from: string; date: string | null; text: string; attachments: { n: number; name: string; type: string; size: number }[] }

const size = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024)).toLocaleString(locale())} KB` : `${(n / 1024 / 1024).toLocaleString(locale(), { maximumFractionDigits: 1 })} MB`);

export function EmailSource({ id, onClose }: { id: string; onClose: () => void }) {
  const [s, setS] = useState<Source | null>(null), [error, setError] = useState("");
  useEffect(() => { api<{ source: Source }>("GET", `/api/email-import/${encodeURIComponent(id)}/source`).then((r) => setS(r.source), (e) => setError(errorText(e))); }, [id]);
  const base = `/api/email-import/${encodeURIComponent(id)}`;
  const date = s?.date ? Date.parse(s.date) : NaN;
  return <FormPanel wide title={<><Mail className="size-4" />{t("Source e-mail")}</>} onClose={onClose}
    footer={<>
      <Button variant="outline" asChild><a href={`${base}/original`} download><Download />{t("Download original (.eml)")}</a></Button>
      <Button variant="ghost" onClick={onClose}>{t("Close")}</Button>
    </>}>
    <ErrorText msg={error} />
    {!s ? !error && <Loading /> : <>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-muted-foreground">{t("Subject")}</dt><dd className="min-w-0 break-words font-medium">{s.subject || "—"}</dd>
        <dt className="text-muted-foreground">{t("From")}</dt><dd className="min-w-0 break-words" translate="no">{s.from || "—"}</dd>
        {Number.isFinite(date) && <><dt className="text-muted-foreground">{t("Received")}</dt><dd>{fmtDate(date)}</dd></>}
      </dl>
      {s.attachments.length > 0 && <ul className="flex flex-col gap-1.5">
        {s.attachments.map((a) => <li key={a.n}>
          <a href={`${base}/attachments/${a.n}`} download className="inline-flex max-w-full items-center gap-2 text-sm underline underline-offset-2">
            {a.type === "application/pdf" ? <FileText className="size-4 shrink-0" /> : <Paperclip className="size-4 shrink-0" />}
            <span className="truncate" translate="no">{a.name}</span><span className="shrink-0 text-muted-foreground no-underline">{size(a.size)}</span>
          </a>
        </li>)}
      </ul>}
      <div className="rounded-lg bg-container-inset p-3 text-sm whitespace-pre-wrap break-words" translate="no">{s.text || t("This e-mail has no text; see its attachments.")}</div>
    </>}
  </FormPanel>;
}
