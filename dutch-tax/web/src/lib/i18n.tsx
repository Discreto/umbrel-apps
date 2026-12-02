/**
 * The module has no language switch of its own: it's built into MyFinances, which translates the whole page
 * (English text in, Portuguese out). This shim lets shared kit files call t() here: it only fills in {placeholders}.
 */
export function t(text: string, vars?: Record<string, string | number>): string {
  return vars ? text.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : text;
}
