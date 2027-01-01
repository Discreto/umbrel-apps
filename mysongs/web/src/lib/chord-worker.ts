/** Listening takes some seconds of hard work: done beside the page, so it stays responsive. */
import { detectChords } from "./detect-chords";
self.onmessage = (e: MessageEvent<Float32Array>) => {
  let last = 0;
  const found = detectChords(e.data, (part) => { if (part - last > 0.02) { last = part; self.postMessage({ part }); } });
  self.postMessage({ found });
};
