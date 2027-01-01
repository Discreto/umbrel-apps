/** The vouchers saved on this device, to use without a connection and without signing in: the list, and one voucher with
 *  its code, PIN and barcode. */
import { ArrowLeft, Barcode, ChevronRight, CloudOff, QrCode } from "lucide-react";
import { useState } from "react";
import { BarcodeDialog } from "@/components/barcode";
import { EmptyState, Loading, PageHeader, Section } from "@/components/kit/blocks";
import { SavedPage } from "@/components/saved";
import { ExpiryPill, OrgBadge } from "@/components/voucher-bits";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { fmtDate } from "@/lib/format";
import { dateText, t } from "@/lib/i18n";
import { useNav } from "@/lib/router";
import { useSaved, type Saved } from "@/lib/saved";
import { daysLeftOn, type SavedVoucher, type SlimVoucher } from "@/lib/slim-voucher";
import { money, valueOf } from "@/lib/vouchers";
import { Secret } from "./Voucher";

const Expiry = ({ v }: { v: SlimVoucher }) => { const daysLeft = daysLeftOn(v.expiresOn); return <ExpiryPill v={{ status: "active", daysLeft, expired: daysLeft !== null && daysLeft < 0 }} />; };

export default function Offline() {
  const { id, go } = useNav();
  const all = useSaved<SavedVoucher>();
  const one = id ? all?.find((x) => x.id === id) : undefined;
  return <SavedPage onApp={() => go("vouchers")}>
    {!all ? <Loading /> : one ? <OneVoucher key={one.id} saved={one} /> : <>
      <PageHeader title={t("Saved vouchers")} description={t("On this device, ready without internet.")} />
      {!all.length ? <EmptyState icon={CloudOff} title={t("Nothing saved")}>{t("While you are online, open a voucher and press Keep on this device.")}</EmptyState>
        : <Card className="gap-0 divide-y overflow-hidden p-0">{[...all].sort((a, b) => (a.data.voucher.expiresOn ?? "9999").localeCompare(b.data.voucher.expiresOn ?? "9999") || a.data.voucher.organisation.localeCompare(b.data.voucher.organisation)).map(({ id: key, data: { voucher: v } }) =>
          <button key={key} type="button" onClick={() => go(`offline/${key}`)} className="flex w-full items-center gap-3 px-4 py-4 text-left hover:bg-accent/60">
            <OrgBadge name={v.organisation} />
            <span className="min-w-0 flex-1"><span className="block truncate font-medium" translate="no">{v.organisation}</span>
              <span className="privacy-sensitive block truncate text-sm text-muted-foreground">{[money(valueOf(v), v.currency), v.title].filter(Boolean).join(" · ") || t("No amount")}</span></span>
            <Expiry v={v} /><ChevronRight className="size-4 shrink-0 text-subdued" /></button>)}</Card>}
    </>}
  </SavedPage>;
}

function OneVoucher({ saved: { savedAt, data: { voucher: v, code, pin } } }: { saved: Saved<SavedVoucher> }) {
  const { go } = useNav();
  const [barcode, setBarcode] = useState<"qr" | "bar" | null>(null);
  const value = valueOf(v);
  return <>
    <Button variant="ghost" size="sm" className="mb-3 -ml-2 text-muted-foreground" onClick={() => go("offline")}><ArrowLeft />{t("Saved vouchers")}</Button>
    <PageHeader title={<span className="flex items-center gap-3"><OrgBadge name={v.organisation} size="lg" /><span className="min-w-0"><span className="block break-words" translate="no">{v.organisation}</span>
      {v.title && <span className="block text-sm font-normal text-muted-foreground lg:text-base">{v.title}</span>}</span></span>} />
    <Section title={t("Voucher")} action={<Expiry v={v} />} contentClassName="flex flex-col gap-5">
      <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
        <div><div className="text-sm text-muted-foreground">{v.amount !== null && v.balance !== v.amount ? t("Left on it") : t("Worth")}</div>
          <div className="privacy-sensitive text-3xl font-medium tabular-nums">{value !== null ? money(value, v.currency) : "—"}</div></div>
        <div><div className="text-sm text-muted-foreground">{t("Expires")}</div><div className="text-lg">{v.expiresOn ? dateText(v.expiresOn) : t("Never")}</div></div>
      </div>
      {code && <Secret label={t("Voucher code")} hint={v.codeHint} value={code} onReveal={async () => code} />}
      {code && <div className="flex flex-wrap gap-2">{(["qr", "bar"] as const).map((kind) => <Button key={kind} variant="outline" onClick={() => setBarcode(kind)}>
        {kind === "qr" ? <QrCode /> : <Barcode />}{t(kind === "qr" ? "Show as QR code" : "Show as barcode")}</Button>)}</div>}
      {pin && <Secret label={t("PIN")} hint="" value={pin} onReveal={async () => pin} />}
      {!code && !pin && <p className="text-sm text-muted-foreground">{t("This voucher has no code or PIN.")}</p>}
      {v.note && <p className="text-sm whitespace-pre-line" translate="no">{v.note}</p>}
      <p className="text-sm text-muted-foreground">{t("Saved {x}. The balance may have changed since.", { x: fmtDate(savedAt) })}</p>
    </Section>
    {barcode && <BarcodeDialog code={code} kind={barcode} scanned={v.codeFormat} title={v.organisation} onClose={() => setBarcode(null)} />}
  </>;
}
