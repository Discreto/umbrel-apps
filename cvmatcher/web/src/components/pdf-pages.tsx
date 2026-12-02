/**
 * A PDF drawn page by page in the app (PDF.js), so it shows the same everywhere: phone browsers can't show
 * a PDF inside a page, and showed a broken-file icon instead. PDF.js loads only when a PDF is opened, runs
 * in a worker served by the app itself (the page's CSP allows only 'self'), and never runs scripts in the
 * PDF; WebAssembly decoders are off (the CSP doesn't allow compiling it), so rare JPEG 2000 images may not show.
 */
import { Loader2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

export function PdfPages({ url, title }: { url: string; title: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  useEffect(() => {
    let cancelled = false;
    let destroy: (() => void) | null = null;
    (async () => {
      const [pdfjs, worker] = await Promise.all([import("pdfjs-dist"), import("pdfjs-dist/build/pdf.worker.min.mjs?url")]);
      pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
      const res = await fetch(url, { credentials: "same-origin" });
      if (!res.ok) throw new Error(String(res.status));
      const task = pdfjs.getDocument({ data: new Uint8Array(await res.arrayBuffer()), useWasm: false, enableXfa: false });
      destroy = () => void task.destroy();
      const doc = await task.promise;
      const el = box.current;
      if (cancelled || !el) return;
      el.replaceChildren();
      const width = Math.max(320, el.clientWidth - 32), ratio = Math.min(3, window.devicePixelRatio || 1);
      for (let n = 1; n <= Math.min(doc.numPages, 30); n++) {
        const page = await doc.getPage(n);
        if (cancelled) return;
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: (width / base.width) * ratio });
        const canvas = document.createElement("canvas");
        canvas.width = Math.floor(viewport.width); canvas.height = Math.floor(viewport.height);
        canvas.style.width = "100%"; canvas.style.maxWidth = `${width}px`;
        canvas.className = "mx-auto block rounded-sm bg-white shadow-md";
        canvas.setAttribute("role", "img"); canvas.setAttribute("aria-label", `${title}, page ${n} of ${doc.numPages}`);
        el.appendChild(canvas);
        await page.render({ canvas, viewport }).promise;
        if (n === 1 && !cancelled) setState("ready");
      }
    })().catch(() => { if (!cancelled) setState("failed"); });
    return () => { cancelled = true; destroy?.(); };
  }, [url, title]);
  return <div className="relative h-full overflow-y-auto bg-muted/60 p-4">
    {state === "loading" && <Loader2 className="absolute top-6 left-1/2 -translate-x-1/2 animate-spin text-muted-foreground" />}
    {state === "failed" && <p className="text-sm text-muted-foreground">This PDF can't be shown here. Use Download original, or the other tab for its text.</p>}
    <div ref={box} className="flex flex-col gap-4" />
  </div>;
}
