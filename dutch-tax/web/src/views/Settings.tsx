import { CheckCircle2, Download, Upload, KeyRound, Loader2, Monitor, Moon, Palette, HardDrive, Sun, User } from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, FormGrid, PageHeader, Section } from "@/components/tax";
import { apiUrl, saveState, settingsApi } from "@/lib/api";
import { useEmbedded } from "@/lib/embed";
import { useData } from "@/lib/data";
import { useTheme, type ThemeChoice } from "@/lib/theme";
import { useToast } from "@/lib/toast";

export default function Settings() {
  const d = useData();
  const toast = useToast();
  const { choice, setChoice } = useTheme();
  const embedded = useEmbedded();
  const s = d.settings;
  const [key, setKey] = useState("");
  const [model, setModel] = useState(s.model);
  const [name, setName] = useState(d.name);
  const [busy, setBusy] = useState(false);
  const save = async (b: Parameters<typeof settingsApi.save>[0], done = "Saved") => {
    setBusy(true);
    try {
      d.setSettings(await settingsApi.save(b)); setKey("");
      if (b.apiKey) { const t = await settingsApi.test(); toast(t.ok ? "Key saved and working" : `Key saved, but the test failed: ${t.error}`, !t.ok); } else toast(done);
    } catch (e) { toast((e as Error).message, true); }
    setBusy(false);
  };
  const importFile = async (f: File) => {
    try {
      const j = JSON.parse(await f.text());
      const st = j?.state ?? j;
      if (!st || typeof st !== "object" || !st.years) throw new Error("This is not a Dutch Tax Helper export");
      if (d.example) d.showExample(false);
      await saveState({ ...st, onboarded: true }); await d.reload(); toast("Figures imported");
    } catch (e) { toast((e as Error).message, true); }
  };
  const test = async () => { setBusy(true); const t = await settingsApi.test(); toast(t.ok ? "The key works" : t.error, !t.ok); setBusy(false); };

  return <>
    <PageHeader title={embedded ? "Tax settings" : "Settings"} description="Changes apply right away; no restart needed." />
    <div className="flex max-w-3xl flex-col gap-4">
      <Section title={<><User className="size-4 text-muted-foreground" />You</>} description="Used to greet you on the home screen.">
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); d.setName(name.trim()); toast("Name saved"); }}>
          <Input aria-label="Your name" placeholder="Your name" value={name} onChange={(e) => setName(e.target.value)} /><Button type="submit" variant="outline">Save</Button>
        </form>
      </Section>

      <Section title={<><KeyRound className="size-4 text-muted-foreground" />Reading documents with Claude</>}
        description="Optional. With an Anthropic API key, uploaded statements are sent from your Umbrel to the Anthropic API to read the figures. Without a key, everything stays on your Umbrel and you type figures yourself."
        action={s.hasKey ? <Badge variant="secondary"><CheckCircle2 className="text-positive" />Key saved {s.keyHint}</Badge> : <Badge variant="outline">No key</Badge>}>
        {!s.canExtract ? <p className="text-sm text-muted-foreground">Not available in the preview. Install the app on your Umbrel to use it.</p> : <div className="flex flex-col gap-4">
          <FormGrid>
            {s.managed ? <Field label="Anthropic API key"><p className="text-sm text-muted-foreground">{s.hasKey ? "The key comes from MyKeys. Change it there." : "MyKeys has no key for this AI now. Add the Anthropic key in MyKeys."}</p></Field> : <Field label={s.hasKey ? "Replace API key" : "Anthropic API key"} hint={<>Create one at <a className="underline underline-offset-4" href="https://console.anthropic.com/settings/keys" target="_blank" rel="noreferrer">console.anthropic.com</a>. Billed to your Anthropic account. Stored only on your Umbrel and never shown again.</>}>
              <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (key.trim()) save({ apiKey: key }); }}>
                <Input type="password" autoComplete="off" placeholder="sk-ant-…" value={key} onChange={(e) => setKey(e.target.value)} /><Button type="submit" disabled={busy || !key.trim()}>{busy && <Loader2 className="animate-spin" />}Save</Button></form>
            </Field>}
            <Field label="Model">
              <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); save({ model }, "Model saved"); }}>
                <Input value={model} onChange={(e) => setModel(e.target.value)} /><Button type="submit" variant="outline" disabled={busy}>Save</Button></form>
            </Field>
          </FormGrid>
          {s.hasKey && <div className="flex flex-wrap gap-2"><Button variant="outline" disabled={busy} onClick={test}>Test key</Button>{!s.managed && <Button variant="ghost" disabled={busy} onClick={() => save({ clearKey: true }, "Key removed")}>Remove key</Button>}</div>}
        </div>}
      </Section>

      {!embedded && <Section title={<><Palette className="size-4 text-muted-foreground" />Appearance</>} description="Follows your system unless you choose otherwise.">
        <div className="segmented" role="tablist">
          {([["light", "Light", Sun], ["dark", "Dark", Moon], ["system", "System", Monitor]] as const).map(([k, l, I]) => <button key={k} aria-pressed={choice === k} onClick={() => setChoice(k as ThemeChoice)}><I className="size-4" />{l}</button>)}
        </div>
      </Section>}

      <Section title={<><HardDrive className="size-4 text-muted-foreground" />Your data</>}
        description={<>Figures, notes and documents are saved in the app's data folder on your Umbrel and included in Umbrel backups. Saving: {d.saving === "saving" ? "saving…" : d.saving === "error" ? "last save failed" : "up to date"}.</>}>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" asChild><a href={apiUrl("/export")} data-export download="dutch-tax-helper-export.json"><Download />Export everything (JSON)</a></Button>
          <Button variant="outline" asChild><label className="cursor-pointer"><Upload />Import figures<input type="file" accept="application/json,.json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) importFile(f); e.target.value = ""; }} /></label></Button>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">The export holds your figures and the document list, never your API key. Importing replaces the figures you have now; documents are not included.</p>
      </Section>
    </div>
  </>;
}
