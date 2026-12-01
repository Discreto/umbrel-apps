/** "Your setup" sidebar (next to the rail, like MyFinances' accounts sidebar): home country, VPN and
 *  the services you pay for, each one tap away from Settings. Opens as a drawer on a phone. */
import { Flag } from "@/components/kit/flag";
import { ChevronRight, Settings2 } from "lucide-react";
import { countryName } from "@/lib/countries";
import { useData } from "@/lib/data";
import { useNav } from "@/lib/router";
import { initials, ServiceLogo } from "./stream";

export function SetupSidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { settings, vpns, vpn } = useData();
  const { go } = useNav();
  const open = () => { go("settings"); onNavigate?.(); };
  const covered = vpn ? (settings.vpnProvider === "custom" ? settings.customVpnCountries.length : vpns.vpns.find((v) => v.id === vpn.id)?.all ? "all" : vpns.vpns.find((v) => v.id === vpn.id)?.countries.length ?? 0) : 0;
  const row = (key: string, avatar: React.ReactNode, name: string, sub: string, right?: React.ReactNode) =>
    <button key={key} onClick={open} className="flex items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-secondary/60">
      {avatar}<span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{name}</span><span className="block truncate text-xs text-muted-foreground">{sub}</span></span>{right}
    </button>;
  const dot = (color: string, text: React.ReactNode) => <span className="flex size-8 shrink-0 items-center justify-center rounded-full text-xs font-medium uppercase" style={{ color, background: `color-mix(in oklab, ${color} 12%, transparent)` }}>{text}</span>;
  return <div className="setup-sidebar flex flex-col gap-4">
    <div className="px-1">
      <div className="text-sm text-muted-foreground">Home country</div>
      <div className="flex items-center gap-2 text-2xl font-medium"><Flag code={settings.homeCountry} name={countryName(settings.homeCountry)} size="lg" />{countryName(settings.homeCountry)}</div>
    </div>
    <button onClick={open} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm font-medium text-muted-foreground hover:bg-secondary/60 hover:text-foreground"><Settings2 className="size-4" />Change your setup</button>
    <div className="flex flex-col gap-3">
      <details open className="group/acc">
        <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm font-medium text-muted-foreground hover:bg-secondary/60 [&::-webkit-details-marker]:hidden">
          <ChevronRight className="size-4 transition-transform group-open/acc:rotate-90" />VPN</summary>
        <div className="mt-1 flex flex-col">
          {row("vpn", dot("#875bf7", vpn ? initials(vpn.name) : "–"), vpn ? vpn.name : "No VPN", vpn ? (covered === "all" ? "nearly every country" : `${covered} countries`) : "the VPN column is off")}
        </div>
      </details>
      <details open className="group/acc">
        <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm font-medium text-muted-foreground hover:bg-secondary/60 [&::-webkit-details-marker]:hidden">
          <ChevronRight className="size-4 transition-transform group-open/acc:rotate-90" />My subscriptions<span className="ml-auto tabular-nums">{settings.myServices.length}</span></summary>
        <div className="mt-1 flex flex-col">
          {settings.myServices.map((s) => row(s, <ServiceLogo name={s} size="lg" className="rounded-full" />, s, "listed first in results"))}
          {!settings.myServices.length && <p className="px-2 text-sm text-muted-foreground">None picked. Add the services you pay for in Settings.</p>}
        </div>
      </details>
    </div>
  </div>;
}
