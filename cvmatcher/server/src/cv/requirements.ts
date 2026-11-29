/**
 * Requirements from an uploaded job description: the bullet points (and the lines under a
 * "Requirements" style heading) become suggested criteria, without any AI. The person reviews them
 * before anything is saved. Pure function on text: nothing from the file is executed or rendered.
 */
export interface RequirementSuggestion { text: string; weight: number; mustHave: boolean }

const BULLET = /^\s*(?:[-–—•*·▪●◦○■□✓✔➢>]|\(?\d{1,2}[.)]|\(?[a-z][.)])\s+/i;
// headings in English, Dutch and Portuguese
const MUST = /\b(requirements?|required|must[- ]haves?|qualifications?|what you (?:bring|need|have)|who you are|your profile|profile|skills|experience|functie-?eisen|vereisten|eisen|wat (?:breng|vraag|zoeken)|wie (?:ben|zoeken)|requisitos|perfil|competências)\b/i;
const NICE = /\b(nice[- ]to[- ]haves?|preferred|bonus|a plus|pluspunt|is een pré|pre|desirable|valorizamos|diferencial)\b/i;
const OTHER = /\b(what we offer|we offer|benefits|about us|about the (?:role|company)|responsibilities|your role|what you(?:'ll| will) do|wat bieden wij|ons aanbod|taken|oferecemos|responsabilidades|apply|how to apply|salary)\b/i;

export function requirementLines(text: string): RequirementSuggestion[] {
  const out: RequirementSuggestion[] = [];
  const seen = new Set<string>();
  let section: "must" | "nice" | "other" | "none" = "none";
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\s+/g, " ").trim();
    if (!line) continue;
    const bullet = BULLET.test(line);
    const body = line.replace(BULLET, "").replace(/[;,.]$/, "").trim();
    // a short line without a bullet, often ending in ":", is a heading
    if (!bullet && body.length <= 60 && (/:$/.test(line) || !/[.!?]$/.test(line))) {
      if (NICE.test(body)) { section = "nice"; continue; }
      if (OTHER.test(body)) { section = "other"; continue; }
      if (MUST.test(body)) { section = "must"; continue; }
    }
    if (section === "other") continue;
    if (!bullet && section === "none") continue;
    if (body.length < 8 || body.length > 300) continue;
    const key = body.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const nice = section === "nice" || NICE.test(body);
    out.push({ text: body, weight: nice ? 1 : 3, mustHave: !nice && /\b(must|required|essential|minimum|at least|vereist|minimaal|obrigatório)\b/i.test(body) });
    if (out.length >= 30) break;
  }
  return out;
}
