/** The start screen: keys found in the apps (waiting for a decision), then every key and who may use it. */
import { Import } from "lucide-react";
import { useState } from "react";
import { ApiMenu, type ApiDef } from "@/components/kit/apis";
import { CheckRow, ConfirmButton, Loading, Notice, PageHeader, Section } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { t } from "@/lib/i18n";
import { useAuth } from "@/lib/auth";
import { useKeys, type Overview } from "@/lib/keys";
import { notify } from "@/lib/toast";
import { appOf, SERVICES, serviceOf } from "../../../server/src/shared/services";

const text = (e: unknown) => (e as Error).message;

export default function Keys() {
  const { isAdmin } = useAuth(), { data, problem, change } = useKeys();
  const head = <PageHeader title={t("Keys")} description={t("Add a key once. Your apps then offer the services that have one.")} />;
  if (!isAdmin) return <>{head}<Notice>{t("An admin looks after the keys.")}</Notice></>;
  if (!data) return <>{head}{problem ? <Notice tone="warn">{problem}</Notice> : <Loading />}</>;
  const catalog: ApiDef[] = SERVICES.map((s) => ({ id: s.id, name: s.name, group: s.group, what: s.what, how: s.how, link: s.link, extra: data.services[s.id]!.keySet ? <WhoMay data={data} id={s.id} /> : undefined }));
  return <>{head}<div className="flex flex-col gap-4">
    {data.found.length > 0 && <Found data={data} />}
    <ApiMenu title="Your keys" catalog={catalog} status={data.services} description={t("Keys are stored encrypted on your Umbrel and never shown again.")}
      emptyText="No keys yet. Add one from the list of services your apps can use." pickText="The services your apps can use. Pick one, then paste its key."
      onSave={(id, key) => change("PUT", `/api/keys/${id}`, { key }, "Key saved")} onRemove={(id) => change("DELETE", `/api/keys/${id}`, undefined, "Key removed")} />
  </div></>;
}

/** The apps that can use a service, each with its switch. */
function WhoMay({ data, id }: { data: Overview; id: string }) {
  const { change } = useKeys(), [busy, setBusy] = useState(false);
  const set = async (app: string, allowed: boolean) => { setBusy(true); try { await change("PUT", `/api/keys/${id}/apps/${app}`, { allowed }); } catch (e) { notify(text(e), true); } setBusy(false); };
  return <fieldset className="flex flex-col gap-2.5 border-t pt-3"><legend className="sr-only">{t("Apps that may use it")}</legend>
    <div className="text-sm font-medium" aria-hidden>{t("Apps that may use it")}</div>
    {Object.entries(data.services[id]!.apps).map(([app, allowed]) => <CheckRow key={app} label={<><span translate="no">{appOf(app)?.name}</span>{data.apps.find((a) => a.id === app)?.has.includes(id) && <span className="text-muted-foreground"> · {t("has the key")}</span>}</>}>
      <Checkbox checked={allowed} disabled={busy} onCheckedChange={(v) => void set(app, v === true)} /></CheckRow>)}
  </fieldset>;
}

function Found({ data }: { data: Overview }) {
  const { change } = useKeys(), [busy, setBusy] = useState(false);
  const act = async (f: Overview["found"][number], what: "use" | "drop") => { setBusy(true); try { await change("POST", `/api/found/${f.service}/${f.app}/${what}`, {}, what === "use" ? "Key saved" : "Key removed"); } catch (e) { notify(text(e), true); } setBusy(false); };
  return <Section title={<><Import className="size-4" />{t("Found in your apps")}</>} description={t("These keys were saved in the apps themselves. Use a key to share it with every app that can use it.")}>
    <div className="found flex flex-col divide-y rounded-lg border">{data.found.map((f) => {
      const s = data.services[f.service]!;
      return <div key={`${f.service} ${f.app}`} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
        <div className="min-w-0 flex-1 basis-64"><div className="font-medium" translate="no">{serviceOf(f.service)?.name}</div>
          <div className="text-sm text-muted-foreground">{t("Key ending {x}, from {app}", { x: f.ending, app: appOf(f.app)?.name ?? "" })}</div>
          {s.keySet && <div className="text-sm text-muted-foreground">{t("Another key is in use now, ending {x}", { x: s.keyHint })}</div>}</div>
        <div className="ml-auto flex items-center gap-2"><ConfirmButton disabled={busy} confirmText="Click again to remove the key" onConfirm={() => void act(f, "drop")}>{t("Remove")}</ConfirmButton>
          <Button size="sm" disabled={busy} onClick={() => void act(f, "use")}>{t("Use this key")}</Button></div>
      </div>; })}</div>
  </Section>;
}
