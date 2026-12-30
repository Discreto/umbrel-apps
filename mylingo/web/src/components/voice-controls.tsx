/** How speaking and listening work on this device. */
import { CheckRow } from "@/components/kit/blocks";
import { Checkbox } from "@/components/ui/checkbox";
import { t } from "@/lib/i18n";
import { languageInText } from "@/lib/practice";
import type { VoiceSettings } from "@/lib/voice";

export function VoiceControls({ v, hasVoice, target, listens, onChange }: { v: VoiceSettings; hasVoice: boolean; target: string; listens: boolean; onChange: (v: VoiceSettings) => void }) {
  return <div className="flex flex-col gap-3 text-sm">
    {hasVoice ? <>
      <CheckRow label={t("Read answers aloud")}><Checkbox checked={v.auto} onCheckedChange={(x) => onChange({ ...v, auto: x === true })} /></CheckRow>
      <div className="segmented self-start" role="group" aria-label={t("Speed")}>{([[0.7, "Slow"], [0.85, "Calm"], [1, "Normal"]] as const).map(([r, l]) => <button key={r} type="button" aria-pressed={v.rate === r} onClick={() => onChange({ ...v, rate: r })}>{t(l)}</button>)}</div>
    </> : <p className="text-muted-foreground">{t("This device has no voice for {x}. You can add one in its language or accessibility settings.", { x: languageInText(target) })}</p>}
    <CheckRow label={t("Send what I say straight away")}><Checkbox checked={v.direct} onCheckedChange={(x) => onChange({ ...v, direct: x === true })} /></CheckRow>
    <p className="text-xs text-muted-foreground">{listens ? t("When you speak, the recording goes to Gemini, which writes it down. It isn't kept here.") : t("When you speak, your browser writes it down. Most browsers use their maker's online service for that.")}</p>
  </div>;
}
