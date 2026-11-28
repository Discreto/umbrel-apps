/** Upload checks by content, not by file name (A05-6). */
const starts = (b: Uint8Array, sig: number[]) => sig.every((x, i) => b[i] === x);
const ZIP = [0x50, 0x4b, 0x03, 0x04], OLE = [0xd0, 0xcf, 0x11, 0xe0], PDF = [0x25, 0x50, 0x44, 0x46, 0x2d];
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], JPEG = [0xff, 0xd8, 0xff];
const OTHER_BINARY = [[0x1f, 0x8b], [0x37, 0x7a, 0xbc, 0xaf], [0x52, 0x61, 0x72, 0x21], [0x47, 0x49, 0x46, 0x38], [0x7f, 0x45, 0x4c, 0x46], [0x4d, 0x5a]];

function isText(b: Uint8Array) {
  if (starts(b, [0xff, 0xfe]) || starts(b, [0xfe, 0xff])) return true; // UTF-16 with a byte-order mark
  const n = Math.min(b.length, 65536);
  for (let i = 0; i < n; i++) if (b[i] === 0) return false;
  return true;
}

/** Bank exports: CSV, TXT or CAMT.053 XML. Excel and other binaries are refused. */
export function looksLikeTextFile(b: Uint8Array): "text" | "excel" | "binary" {
  if (starts(b, ZIP) || starts(b, OLE)) return "excel";
  if (starts(b, PDF) || starts(b, PNG) || starts(b, JPEG) || OTHER_BINARY.some((s) => starts(b, s))) return "binary";
  return isText(b) ? "text" : "binary";
}

/** Tax documents: PDF, PNG, JPEG or plain text. */
export function taxDocumentKind(b: Uint8Array): "pdf" | "png" | "jpeg" | "text" | null {
  if (starts(b, PDF)) return "pdf";
  if (starts(b, PNG)) return "png";
  if (starts(b, JPEG)) return "jpeg";
  if (looksLikeTextFile(b) === "text" && b.length > 0) return "text";
  return null;
}
