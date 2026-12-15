/** Your vouchers (soonest expiry first) or the used and expired ones, with a search and Add a voucher. */
import { Archive, Plus, Search, Ticket } from "lucide-react";
import { useEffect, useState } from "react";
import { VoucherCard } from "@/components/voucher-bits";
import { VoucherForm } from "@/components/voucher-form";
import { EmptyState, Loading, PageHeader } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { errorText } from "@/lib/api";
import { plural, t } from "@/lib/i18n";
import { useNav } from "@/lib/router";
import { notify } from "@/lib/toast";
import { listVouchers, type Voucher } from "@/lib/vouchers";

export default function Vouchers({ archive = false }: { archive?: boolean }) {
  const { go } = useNav();
  const [list, setList] = useState<Voucher[] | null>(null);
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState(false);
  useEffect(() => {
    const load = () => listVouchers(archive ? "archive" : "active").then(setList, (e) => { notify(errorText(e), true); setList([]); });
    void load();
    window.addEventListener("vouchers-changed", load);
    return () => window.removeEventListener("vouchers-changed", load);
  }, [archive]);
  const needle = q.trim().toLowerCase();
  const shown = (list ?? []).filter((v) => !needle || `${v.organisation} ${v.title} ${v.note}`.toLowerCase().includes(needle));

  return <>
    <PageHeader title={archive ? t("Used & expired") : t("Vouchers")} description={list ? plural(list.length, "{n} voucher", "{n} vouchers") : undefined}
      action={!archive && <Button onClick={() => setAdding(true)}><Plus />{t("Add a voucher")}</Button>} />
    {list && list.length > 6 && <div className="relative mb-4 max-w-sm"><Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input className="pl-9" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Find a voucher…")} aria-label={t("Find a voucher…")} /></div>}
    {!list ? <Loading /> : !list.length ? (archive
      ? <EmptyState icon={Archive} title={t("Nothing here yet")}>{t("Vouchers you mark as used, and the ones that expire, move here.")}</EmptyState>
      : <EmptyState icon={Ticket} title={t("No vouchers yet")} action={<Button onClick={() => setAdding(true)}><Plus />{t("Add a voucher")}</Button>}>
        {t("Keep your gift cards and vouchers in one place, with their codes, and get a reminder before they expire.")}</EmptyState>)
      : !shown.length ? <p className="py-6 text-center text-sm text-muted-foreground">{t("No voucher matches.")}</p>
      : <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">{shown.map((v) => <VoucherCard key={v.id} v={v} />)}</div>}
    {adding && <VoucherForm onClose={() => setAdding(false)} onSaved={(v) => { setAdding(false); go(`voucher/${v.id}`); }} />}
  </>;
}
