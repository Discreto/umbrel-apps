/** Settings → APIs in MyFinances: the kit's APIs menu. The one outside service is Anthropic, used by Taxes to read
 *  uploaded statements; its key is kept by the Taxes module (/api/tax/settings, encrypted in this database), so this
 *  menu and Taxes → Settings show and change the same key. */
import { useEffect, useState } from "react";
import { ApiMenu, type ApiDef, type MyKeysInfo } from "@/components/kit/apis";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { t } from "@/lib/i18n";
import { useToast } from "@/lib/toast";

interface TaxSettings { hasKey: boolean; keyHint: string; canExtract: boolean }
const CATALOG: ApiDef[] = [
  { id: "anthropic", name: "Anthropic (Claude)", group: "AI", placeholder: "sk-ant-…", link: "https://console.anthropic.com/settings/keys",
    what: "Taxes: reads the figures from the statements you upload. Each statement you send goes from your Umbrel to Anthropic.",
    how: "console.anthropic.com → API keys. Billed to your Anthropic account." },
];

export function ApiSettings() {
  const { isAdmin } = useAuth();
  const toast = useToast();
  const [s, setS] = useState<TaxSettings | null>(null);
  const [from, setFrom] = useState<{ shared: boolean; myKeys: MyKeysInfo } | null>(null);
  // where the key comes from first: that asks MyKeys, so a key added there a moment ago shows
  useEffect(() => { void (async () => {
    if (isAdmin) setFrom(await api<{ shared: boolean; myKeys: MyKeysInfo }>("/settings/apis").catch(() => null));
    setS((await api<{ settings: TaxSettings }>("/tax/state")).settings);
  })().catch(() => {}); }, [isAdmin]);
  if (!s?.canExtract) return null;
  return <ApiMenu catalog={CATALOG} status={{ anthropic: { keySet: s.hasKey, keyHint: s.keyHint, shared: from?.shared } }} canEdit={isAdmin} myKeys={from?.myKeys}
    description="The outside services MyFinances can use. Keys are stored encrypted on your Umbrel and never shown again."
    onSave={async (_id, key) => {
      if (!/^sk-ant-[A-Za-z0-9_-]{20,300}$/.test(key)) throw new Error(t("Paste the key exactly as Anthropic shows it (it starts with sk-ant-)."));
      setS(await api<TaxSettings>("/tax/settings", { method: "PUT", json: { apiKey: key } }));
      const r = await api<{ ok: boolean; error: string }>("/tax/settings/test", { method: "POST" }).catch((e: Error) => ({ ok: false, error: e.message }));
      toast(r.ok ? t("Key saved and working") : t("Key saved, but the test failed: {x}", { x: r.error }), !r.ok);
    }}
    onRemove={async () => { setS(await api<TaxSettings>("/tax/settings", { method: "PUT", json: { clearKey: true } })); toast(t("Key removed")); }} />;
}
