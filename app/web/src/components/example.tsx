/** "Show me an example" button and the banner shown while the example data is loaded. */
import { FlaskConical, Loader2, Sparkles } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useData } from "@/lib/data";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useNav } from "@/lib/router";
import { notify } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { ConfirmButton } from "./finance";

export const useExampleActive = () => useData().settings.example_data === "1";

export function ShowExampleButton({ className, variant = "outline" }: { className?: string; variant?: "outline" | "secondary" | "ghost" | "default" }) {
  const { reload } = useData();
  const { go } = useNav();
  const [busy, setBusy] = useState(false);
  return <Button variant={variant} className={cn("show-example", className)} disabled={busy} onClick={async () => {
    setBusy(true);
    try {
      const { loadExample } = await import("@/example/load");
      await loadExample();
      await reload();
      go("overview");
      notify("Example data loaded. Nothing in it is real.");
    } catch (e) { notify((e as Error).message, true); await reload(); }
    finally { setBusy(false); }
  }}>{busy ? <><Loader2 className="animate-spin" />Loading the example…</> : <><Sparkles />Show me an example</>}</Button>;
}

export function RemoveExampleButton({ className, size = "sm" }: { className?: string; size?: "sm" | "default" }) {
  const { reload } = useData();
  const { go } = useNav();
  const { withReauth } = useAuth();
  return <ConfirmButton variant="outline" size={size} className={cn("remove-example", className)} confirmText="Click again to remove it all" onConfirm={async () => {
    try {
      await withReauth(() => api("/example", { method: "DELETE" })); // asks for the password if needed (A06-4)
      await reload();
      go("overview");
      notify("Example data removed. Ready for your own.");
    } catch (e) { if ((e as Error).message !== "Cancelled") notify((e as Error).message, true); }
  }}>Remove example data</ConfirmButton>;
}

export function ExampleBanner() {
  if (!useExampleActive()) return null;
  return <div className="example-banner mb-6 flex flex-wrap items-center gap-3 rounded-xl bg-card px-4 py-3 text-sm shadow-border-xs">
    <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-[#875bf7]/12 text-[#875bf7]"><FlaskConical className="size-4" /></span>
    <div className="min-w-0 flex-1 basis-2/3 sm:basis-0"><div className="font-medium">You're looking at example data</div>
      <div className="text-muted-foreground">Nothing here is real. Remove it before you upload your own bank files.</div></div>
    <RemoveExampleButton />
  </div>;
}
