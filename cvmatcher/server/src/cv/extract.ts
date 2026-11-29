import mammoth from "mammoth";
import type { CvFileType } from "../security/uploads.js";
import { HttpError } from "../security/http.js";

export const MAX_CV_CHARS = 60_000;
export const MIN_CV_CHARS = 200;
const MAX_PDF_PAGES = 40;
const EXTRACT_TIMEOUT_MS = 20_000;

export interface Extracted {
  text: string;
  truncated: boolean;
}

/** Plain text from a CV. The file is parsed, never executed or rendered. */
export async function extractCvText(buf: Buffer, type: CvFileType): Promise<Extracted> {
  return extractText(buf, type, { what: "CV", minChars: MIN_CV_CHARS, maxChars: MAX_CV_CHARS });
}

/** Plain text from an uploaded document (a CV, or a job description with its requirements). */
export async function extractText(buf: Buffer, type: CvFileType, o: { what: string; minChars: number; maxChars: number }): Promise<Extracted> {
  const raw = await withTimeout(rawText(buf, type), EXTRACT_TIMEOUT_MS);
  const text = cleanText(raw);
  if (text.length < o.minChars) {
    throw new HttpError(
      422,
      "no_text",
      `Very little text could be read from this ${o.what}. If it is a scanned image, please upload a text-based PDF, Word file or .txt.`,
    );
  }
  if (text.length > o.maxChars) return { text: text.slice(0, o.maxChars), truncated: true };
  return { text, truncated: false };
}

async function rawText(buf: Buffer, type: CvFileType): Promise<string> {
  if (type === "txt") return buf.toString("utf8");
  if (type === "docx") {
    try {
      const result = await mammoth.extractRawText({ buffer: buf });
      return result.value;
    } catch {
      throw new HttpError(400, "bad_file", "This Word file could not be read.");
    }
  }
  return pdfText(buf);
}

async function pdfText(buf: Buffer): Promise<string> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  // pdfjs >= 6 has no eval-based font path at all (the CVE-2024-4367 class); fonts are not rendered here anyway.
  const task = pdfjs.getDocument({
    data: new Uint8Array(buf),
    disableFontFace: true,
    useSystemFonts: false,
    enableXfa: false,
    verbosity: 0,
  });
  let doc;
  try {
    doc = await task.promise;
  } catch {
    await task.destroy();
    throw new HttpError(400, "bad_file", "This PDF could not be read. It may be damaged or password-protected.");
  }
  try {
    const pages = Math.min(doc.numPages, MAX_PDF_PAGES);
    const out: string[] = [];
    for (let i = 1; i <= pages; i++) {
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      let line = "";
      for (const item of content.items) {
        if (!("str" in item)) continue;
        line += item.str;
        if (item.hasEOL) {
          out.push(line);
          line = "";
        } else if (item.str && !item.str.endsWith(" ")) {
          line += " ";
        }
      }
      if (line) out.push(line);
      out.push("");
      page.cleanup();
    }
    return out.join("\n");
  } finally {
    await task.destroy();
  }
}

export function cleanText(s: string): string {
  return s
    .normalize("NFC")
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u00ad\u200b-\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069\ufeff]/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new HttpError(422, "timeout", "Reading this file took too long.")), ms);
  });
  return Promise.race([p, timeout]).finally(() => clearTimeout(timer));
}
