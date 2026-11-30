/** The archive: packages you confirmed you received. They're no longer tracked. */
import { Archive as ArchiveIcon, ArchiveRestore } from "lucide-react";
import { useEffect, useState } from "react";
import { ConfirmButton, EmptyState, ErrorText, Loading, PageHeader, Section, tableBox, tableHead } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CarrierLogo, type Parcel } from "@/components/parcel";
import { api, errorText } from "@/lib/api";
import { fmtDate } from "@/lib/format";
import { useNav } from "@/lib/router";
import { notify } from "@/lib/toast";

export default function Archive() {
  const { go } = useNav();
  const [list, setList] = useState<Parcel[] | null>(null);
  const [error, setError] = useState("");
  const load = () => api<{ parcels: Parcel[] }>("GET", "/api/parcels?view=archived").then((r) => setList(r.parcels), (e) => setError(errorText(e)));
  useEffect(() => { void load(); }, []);
  return <>
    <PageHeader title="Archive" description="Packages you confirmed you received. They're no longer tracked; bring one back if you confirmed it by mistake." />
    <ErrorText msg={error} />
    <Section title={list ? `${list.length} package${list.length === 1 ? "" : "s"}` : "Packages"}>
      {list === null ? <Loading />
        : !list.length ? <EmptyState icon={ArchiveIcon} title="Nothing here yet">When a package is delivered, press "I received it" and it moves here.</EmptyState>
        : <div className={tableBox}><Table>
          <TableHeader className={tableHead}><TableRow><TableHead>Package</TableHead><TableHead>Carrier</TableHead><TableHead>Received</TableHead><TableHead /></TableRow></TableHeader>
          <TableBody>{list.map((p) => <TableRow key={p.id}>
            <TableCell><a href={`#parcel/${p.id}`} onClick={(e) => { e.preventDefault(); go(`parcel/${p.id}`); }} className="font-medium hover:underline">{p.name}</a>
              <div className="text-xs text-muted-foreground">{[p.shop, p.number].filter(Boolean).join(" · ")}</div></TableCell>
            <TableCell className="text-muted-foreground"><span className="inline-flex items-center gap-2"><CarrierLogo carrier={p.carrier} logo={p.logo} className="size-7" />{p.carrier || "–"}</span></TableCell>
            <TableCell className="text-muted-foreground">{p.receivedAt ? fmtDate(p.receivedAt) : ""}</TableCell>
            <TableCell><div className="flex items-center justify-end gap-1">
              <Button size="sm" variant="ghost" onClick={async () => { try { await api("POST", `/api/parcels/${p.id}/restore`); notify("Back in your packages"); await load(); } catch (e) { notify(errorText(e), true); } }}><ArchiveRestore />Restore</Button>
              <ConfirmButton confirmText="Delete?" onConfirm={async () => { try { await api("DELETE", `/api/parcels/${p.id}`); await load(); notify("Deleted"); } catch (e) { notify(errorText(e), true); } }}>Delete</ConfirmButton>
            </div></TableCell>
          </TableRow>)}</TableBody>
        </Table></div>}
    </Section>
  </>;
}
