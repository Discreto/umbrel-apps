/** A roleplay of your own. */
import { Loader2 } from "lucide-react";
import { useState } from "react";
import { ConfirmButton, ErrorText, Field, FormPanel } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { t } from "@/lib/i18n";
import { said, type OwnScenario } from "@/lib/practice";

export function ScenarioForm({ scenario: s, onClose, onSaved }: { scenario?: OwnScenario; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ title: s?.title ?? "", situation: s?.situation ?? "", aiRole: s?.aiRole ?? "", goals: [0, 1, 2].map((i) => s?.goals[i] ?? "") });
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const run = async (fn: () => Promise<unknown>) => { setBusy(true); setError(""); try { await fn(); onSaved(); } catch (e) { setError(said(e)); setBusy(false); } };
  return <FormPanel title={s ? t("Edit roleplay") : t("Make a roleplay")} description={t("Practise a situation of your own, such as a meeting next week. Write in any language.")} onClose={onClose} footer={<>
    {s && <ConfirmButton size="default" className="mr-auto" disabled={busy} onConfirm={() => void run(() => api("DELETE", `/api/scenarios/${s.id}`))}>{t("Delete")}</ConfirmButton>}
    <Button type="button" variant="ghost" onClick={onClose}>{t("Cancel")}</Button>
    <Button type="submit" form="scenario-form" disabled={busy}>{busy && <Loader2 className="animate-spin" />}{t("Save")}</Button></>}>
    <form id="scenario-form" className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void run(() => api(s ? "PUT" : "POST", s ? `/api/scenarios/${s.id}` : "/api/scenarios", f)); }}>
      <Field label={t("Title")}><Input value={f.title} maxLength={80} required onChange={(e) => setF({ ...f, title: e.target.value })} placeholder={t("Parents' evening at school")} /></Field>
      <Field label={t("What is going on?")}><Textarea rows={2} value={f.situation} maxLength={500} required onChange={(e) => setF({ ...f, situation: e.target.value })} placeholder={t("I talk to my daughter's teacher about how she is doing.")} /></Field>
      <Field label={t("Who does the AI play?")}><Input value={f.aiRole} maxLength={200} required onChange={(e) => setF({ ...f, aiRole: e.target.value })} placeholder={t("A friendly primary school teacher")} /></Field>
      <div className="flex flex-col gap-2"><span className="text-sm leading-none font-medium">{t("Your goals (optional)")}</span>
        {f.goals.map((g, i) => <Input key={i} value={g} maxLength={120} aria-label={t("Goal {n}", { n: i + 1 })} placeholder={t("Goal {n}", { n: i + 1 })} onChange={(e) => setF({ ...f, goals: f.goals.map((x, k) => (k === i ? e.target.value : x)) })} />)}</div>
      <ErrorText msg={error} />
    </form>
  </FormPanel>;
}
