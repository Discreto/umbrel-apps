/** Listens to a song file for its chords, all on this device. */
import { RATE, type Found } from "./detect-chords";

/** Longer recordings need more memory than a phone gives a page. */
const LONGEST = 15 * 60;
export class TooLong extends Error {}

/** Lets this device's own decoder read the file, then listens to it beside the page. */
export async function listen(file: Blob, progress: (part: number) => void, stop: AbortSignal): Promise<Found[]> {
  const sound = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await file.arrayBuffer());
  if (sound.duration > LONGEST) throw new TooLong();
  const one = sound.getChannelData(0).slice();
  for (let c = 1; c < sound.numberOfChannels; c++) { const d = sound.getChannelData(c); for (let i = 0; i < one.length; i++) one[i]! += d[i]!; }
  stop.throwIfAborted();
  const w = new Worker(new URL("./chord-worker.ts", import.meta.url), { type: "module" });
  try {
    return await new Promise<Found[]>((ok, no) => {
      w.onmessage = (e: MessageEvent<{ part: number } | { found: Found[] }>) => ("found" in e.data ? ok(e.data.found) : progress(e.data.part));
      w.onerror = () => no(new Error("listening failed"));
      stop.addEventListener("abort", () => no(new DOMException("stopped", "AbortError")), { once: true });
      w.postMessage(one, [one.buffer]);
    });
  } finally { w.terminate(); }
}
