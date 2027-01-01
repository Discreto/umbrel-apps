/**
 * Languages: English (UK) and Portuguese (Portugal), the same in every app of the store (shared UI kit).
 *
 * Texts are written in English in the code and wrapped in t("…"); Portuguese comes from a dictionary keyed by
 * the English text (the kit's own below, plus each app's in src/lib/pt.ts, registered with addTranslations).
 * Anything without a translation shows in English, so nothing ever goes blank.
 * Placeholders: t("{n} payments", { n: 3 }); in the dictionary {n}, {n1}, {n2} match numbers only, other names any text. The choice is kept per browser; the first visit follows the
 * browser's language. Switching re-renders the whole app (LanguageProvider keys it on the language).
 */
import { Fragment, useEffect, useState, type ReactNode } from "react";
import { APP } from "@/app.config";

export type Lang = "en-GB" | "pt-PT";
export const LANGS: { id: Lang; short: string; name: string }[] = [
  { id: "en-GB", short: "EN", name: "English" },
  { id: "pt-PT", short: "PT", name: "Português" },
];

const KEY = `${APP.id}-lang`;
const PT: Record<string, string> = {};
let lang: Lang = (() => {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === "en-GB" || saved === "pt-PT") return saved;
  } catch { /* private mode */ }
  return typeof navigator !== "undefined" && /^pt\b/i.test(navigator.language || "") ? "pt-PT" : "en-GB";
})();
const listeners = new Set<(l: Lang) => void>();

/** Adds Portuguese texts (keyed by the English text). Call once at start-up, before rendering. */
export function addTranslations(pt: Record<string, string>) { Object.assign(PT, pt); patterns = null; }
export const currentLang = () => lang;
/** The locale for dates and numbers: "en-GB" or "pt-PT". */
export const locale = () => lang;

export function setLang(l: Lang) {
  if (l === lang) return;
  lang = l;
  try { localStorage.setItem(KEY, l); } catch { /* private mode */ }
  if (typeof document !== "undefined") document.documentElement.lang = l;
  listeners.forEach((f) => f(l));
}

/** Translate one text. Unknown texts stay in English. */
export function t(text: string, vars?: Record<string, string | number>): string {
  let out = lang === "pt-PT" ? PT[text] ?? text : text;
  if (vars) for (const [k, v] of Object.entries(vars)) out = out.split(`{${k}}`).join(String(v));
  return out;
}
/** "1 payment" / "3 payments": pick the singular or plural text, then translate. */
export const plural = (n: number, one: string, many: string, vars: Record<string, string | number> = {}) => t(n === 1 ? one : many, { n, ...vars });

const MONTHS: Record<Lang, string[]> = {
  "en-GB": ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
  "pt-PT": ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"],
};
const MONTH_NAMES: Record<Lang, string[]> = {
  "en-GB": ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
  "pt-PT": ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"],
};
const DAYS: Record<Lang, string[]> = {
  "en-GB": ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
  "pt-PT": ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"],
};
/** Month 0-11 → "Jan" / "jan". */
export const monthShort = (i: number) => MONTHS[lang][i] ?? "";
/** Month 0-11 → "January" / "janeiro". */
export const monthName = (i: number) => MONTH_NAMES[lang][i] ?? "";
/** Day of the week 0 (Sunday)-6 → "Mon" / "seg". */
export const dayShort = (i: number) => DAYS[lang][i] ?? "";
/** "2026-06-19" → "19 Jun 2026" / "19 jun 2026"; withYear false → "19 Jun". */
export const dateText = (iso: string | null | undefined, withYear = true) =>
  iso ? `${+iso.slice(8, 10)} ${monthShort(+iso.slice(5, 7) - 1)}${withYear ? ` ${iso.slice(0, 4)}` : ""}` : "–";
/** "2026-06" → "June 2026" / "junho de 2026". */
export const monthText = (ym: string) => (lang === "pt-PT" ? `${monthName(+ym.slice(5, 7) - 1)} de ${ym.slice(0, 4)}` : `${monthName(+ym.slice(5, 7) - 1)} ${ym.slice(0, 4)}`);

// ---- page translator: texts on screen that aren't wrapped in t() are looked up too, so each app only needs its
// dictionary. Exact texts first, then texts with numbers or names in them ("{n} payments", "Hello {name}").
// Elements marked translate="no" (names, amounts, user data) are skipped.
type Pattern = { re: RegExp; names: string[]; pt: string; fixed: number };
let patterns: Pattern[] | null = null;
const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function compile(): Pattern[] {
  return Object.entries(PT).filter(([k]) => k.includes("{")).map(([k, pt]) => {
    // each placeholder is matched by position; a repeated name ({x} … {x}) fills its places in order
    const names: string[] = [];
    let ptOut = pt;
    const re = new RegExp("^" + k.split(/(\{\w+\})/).map((part) => {
      const m = part.match(/^\{(\w+)\}$/);
      if (m) { const slot = `${m[1]}#${names.length}`; names.push(slot); ptOut = ptOut.replace(`{${m[1]}}`, `{${slot}}`); return /^n\d?$/.test(m[1]!) ? "(\\d[\\d.,]*)" : "(.+?)"; }
      return esc(part);
    }).join("") + "$");
    return { re, names, pt: ptOut, fixed: k.replace(/\{\w+\}/g, "").length };
  }).sort((a, b) => b.fixed - a.fixed); // the most specific pattern (most fixed text) wins
}
/** Portuguese for a text shown on screen, or null when there is none. Keeps surrounding spaces. */
export function translateShown(text: string): string | null {
  const core = text.trim();
  if (!core || core.length > 400 || !/[A-Za-z]/.test(core)) return null;
  let out = PT[core];
  if (out === undefined) {
    patterns ??= compile();
    for (const p of patterns) {
      const m = core.match(p.re);
      if (m) { out = p.names.reduce((acc, n, i) => acc.split(`{${n}}`).join(m[i + 1]!), p.pt); break; }
    }
  }
  if (out === undefined || out === core) return null;
  return text.slice(0, text.indexOf(core)) + out + text.slice(text.indexOf(core) + core.length);
}
const ATTRS = ["placeholder", "title", "aria-label"];
const skip = (el: Element | null) => !!el?.closest("[translate=no], script, style, code, pre, textarea, .notranslate");
function translateNode(n: Node) {
  if (n.nodeType === 3) {
    if (skip(n.parentElement)) return;
    const v = translateShown(n.nodeValue || "");
    if (v !== null) n.nodeValue = v;
  } else if (n.nodeType === 1) {
    const el = n as Element;
    if (skip(el)) return;
    for (const a of ATTRS) { const v = el.getAttribute(a); if (v) { const tr = translateShown(v); if (tr !== null) el.setAttribute(a, tr); } }
    if (el instanceof HTMLInputElement && (el.type === "button" || el.type === "submit") && el.value) { const tr = translateShown(el.value); if (tr !== null) el.value = tr; }
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    for (let c = walker.nextNode(); c; c = walker.nextNode()) {
      if (c.nodeType === 3) { if (!skip(c.parentElement)) { const v = translateShown(c.nodeValue || ""); if (v !== null) c.nodeValue = v; } }
      else for (const a of ATTRS) { const v = (c as Element).getAttribute(a); if (v && !skip(c as Element)) { const tr = translateShown(v); if (tr !== null) (c as Element).setAttribute(a, tr); } }
    }
  }
}
let observer: MutationObserver | null = null;
function startPageTranslation() {
  if (observer || typeof document === "undefined") return;
  patterns = null;
  translateNode(document.body);
  observer = new MutationObserver((records) => {
    for (const r of records) {
      if (r.type === "characterData") translateNode(r.target);
      else if (r.type === "attributes") translateNode(r.target);
      else r.addedNodes.forEach(translateNode);
    }
  });
  observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
}
function stopPageTranslation() { observer?.disconnect(); observer = null; }

let regions: Intl.DisplayNames | null = null, regionsLang = "";
/** A country's name in the chosen language ("NL" → "Netherlands" / "Países Baixos"); fallback: the given name or code. */
export function regionName(code: string | null | undefined, fallback?: string): string {
  if (!code) return fallback ?? "";
  try {
    if (regionsLang !== lang) { regions = new Intl.DisplayNames([lang], { type: "region" }); regionsLang = lang; }
    return regions?.of(code.toUpperCase()) || fallback || code;
  } catch { return fallback || code; }
}

/** Re-renders everything below it when the language changes. */
export function LanguageProvider({ children }: { children: ReactNode }) {
  const [l, setL] = useState(lang);
  useEffect(() => {
    document.documentElement.lang = lang;
    listeners.add(setL);
    return () => { listeners.delete(setL); };
  }, []);
  useEffect(() => { if (l === "pt-PT") startPageTranslation(); else stopPageTranslation(); }, [l]);
  return <Fragment key={l}>{children}</Fragment>;
}

export const useLang = () => {
  const [l, setL] = useState(lang);
  useEffect(() => { listeners.add(setL); return () => { listeners.delete(setL); }; }, []);
  return l;
};

/** The kit's own texts (menu, sign-in, settings sections shared by every app). */
addTranslations({
  "Home": "Início",
  "Settings": "Definições",
  "Sign out": "Terminar sessão",
  "Language": "Idioma",
  "Theme": "Tema",
  "Light": "Claro",
  "Dark": "Escuro",
  "System": "Sistema",
  "What's new": "Novidades",
  "Notifications with ntfy only": "Notificações só com ntfy",
  "Phone notifications now go through the ntfy app only.": "As notificações no telemóvel passam a ir só pela app ntfy.",
  "Home Assistant is no longer offered for notifications, and a webhook you had saved is removed. Notifications through the ntfy app work as before.": "O Home Assistant deixa de estar disponível para notificações, e um webhook que tivesse guardado é removido. As notificações pela app ntfy funcionam como antes.",
  "Version 1.0": "Versão 1.0",
  "A shorter What's new, and version 1.0.": "Novidades mais curtas e a versão 1.0.",
  "What's new is shorter: one entry per version, with only the changes you'll notice.": "As Novidades estão mais curtas: uma entrada por versão, só com as alterações que vai notar.",
  "Version 1.0: from now on, a new feature raises the middle number (1.1, 1.2…) and a fix the last one (1.0.1).": "Versão 1.0: a partir de agora, uma novidade sobe o número do meio (1.1, 1.2…) e uma correção o último (1.0.1).",
  "See all": "Ver tudo",
  "Close": "Fechar",
  "Cancel": "Cancelar",
  "Save": "Guardar",
  "Delete": "Eliminar",
  "Remove": "Remover",
  "Edit": "Editar",
  "Add": "Adicionar",
  "Account and settings": "Conta e definições",
  "Menu": "Menu",
  "More": "Mais",
  "Back": "Voltar",
  "Next": "Seguinte",
  "Done": "Concluído",
  "Search": "Pesquisar",
  "Loading…": "A carregar…",
  "Nothing here yet": "Ainda não há nada aqui",
  "Hide {x}": "Ocultar {x}",
  "Show {x}": "Mostrar {x}",
  "Username": "Nome de utilizador",
  "Password": "Palavra-passe",
  "Password again": "Repetir palavra-passe",
  "New password": "Nova palavra-passe",
  "New password again": "Repetir nova palavra-passe",
  "Sign in": "Iniciar sessão",
  "Welcome back": "Bem-vindo de volta",
  "Create your account": "Crie a sua conta",
  "Create account": "Criar conta",
  "Forgot your password?": "Esqueceu-se da palavra-passe?",
  "Back to sign in": "Voltar ao início de sessão",
  "Reset your password": "Repor a palavra-passe",
  "Recovery code": "Código de recuperação",
  "Set new password": "Definir nova palavra-passe",
  "Save your recovery codes": "Guarde os seus códigos de recuperação",
  "I've saved these codes somewhere safe": "Guardei estes códigos num local seguro",
  "Copy": "Copiar",
  "Download": "Transferir",
  "Copied": "Copiado",
  "Enter your password again to do this.": "Introduza novamente a palavra-passe para continuar.",
  "Confirm": "Confirmar",
  "Confirm it's you": "Confirme que é você",
  "Your data stays on your Umbrel.": "Os seus dados ficam no seu Umbrel.",
  "The two passwords don't match.": "As duas palavras-passe não coincidem.",
  "Public address": "Endereço público",
  "Account": "Conta",
  "Security": "Segurança",
  "Sessions": "Sessões",
  "Activity": "Atividade",
  "Something went wrong.": "Algo correu mal.",
  "Appearance": "Aspeto",
  "New": "Novo",
  "Latest": "Mais recente",
  "Earlier": "Anteriores",
  "See all updates": "Ver todas as novidades",
  "Every release, newest first.": "Todas as versões, da mais recente para a mais antiga.",
  "Nothing found.": "Nada encontrado.",
  "Clear": "Limpar",
  "Click again to confirm": "Clique novamente para confirmar",
  "APIs": "APIs",
  "Add an API": "Adicionar uma API",
  "The key works for this service.": "A chave funciona neste serviço.",
  "Check the key": "Verificar a chave",
  "MyKeys looks after the keys now. Add or change them there.": "As chaves estão agora no MyKeys. Adicione-as ou altere-as lá.",
  "MyKeys has no key for this AI now. Choose another one, or add the key in MyKeys.": "O MyKeys já não tem chave para esta IA. Escolha outra ou adicione a chave no MyKeys.",
  "Your keys in one place": "As suas chaves num só lugar",
  "With the new app MyKeys, you add a key once for all your apps.": "Com a nova app MyKeys, adiciona uma chave uma só vez para todas as suas apps.",
  "Keys you saved here show up in MyKeys. Confirm them there and nothing else changes.": "As chaves que guardou aqui aparecem no MyKeys. Confirme-as lá e nada mais muda.",
  "Without MyKeys, you add keys here as before.": "Sem o MyKeys, adiciona as chaves aqui como antes.",
  "Settings → APIs can check whether your RapidAPI key works for this app's service.": "Em Definições → APIs pode verificar se a sua chave RapidAPI funciona no serviço desta app.",
  "Your keys are in MyKeys. Add or change them there, and this app has them within a minute.": "As suas chaves estão no MyKeys. Adicione-as ou altere-as lá e esta app recebe-as em menos de um minuto.",
  "Open MyKeys": "Abrir o MyKeys",
  "From MyKeys": "Do MyKeys",
  "Confirm in MyKeys": "Confirmar no MyKeys",
  "MyKeys has no key for this app yet.": "O MyKeys ainda não tem nenhuma chave para esta app.",
  "Added": "Adicionada",
  "Key saved": "Chave guardada",
  "Required": "Obrigatória",
  "Not set": "Não definida",
  "{name} key": "Chave de {name}",
  "Get a key": "Obter uma chave",
  "Paste the key": "Cole a chave",
  "Saved ({hint}). Paste a new key to replace it.": "Guardada ({hint}). Cole uma nova chave para a substituir.",
  "Save key": "Guardar chave",
  "Replace key": "Substituir chave",
  "Remove key": "Remover chave",
  "Click again to remove the key": "Clique novamente para remover a chave",
  "An admin looks after the keys.": "Um administrador gere as chaves.",
  "No APIs added yet. Add one from the list of services this app can use.": "Ainda não há APIs adicionadas. Adicione uma da lista de serviços que esta app pode usar.",
  "No APIs added yet.": "Ainda não há APIs adicionadas.",
  "The services this app can use. Pick one, then paste its key.": "Os serviços que esta app pode usar. Escolha um e cole a respetiva chave.",
  "Find an API…": "Procurar uma API…",
  "No API matches.": "Nenhuma API corresponde.",
  "Continue": "Continuar",
  "I've saved these codes. I understand they're shown only once.": "Guardei estes códigos. Compreendo que só são mostrados uma vez.",
  "Enter your password to continue. This keeps someone who finds your device unlocked from deleting your data.": "Introduza a palavra-passe para continuar. Assim, quem encontrar o seu dispositivo desbloqueado não consegue apagar os seus dados.",
  "Choose…": "Escolher…",
  "Search…": "Pesquisar…",
  "All": "Tudo",
  "{n} selected": "{n} selecionados",
  // shared by every app's sign-in and Settings
  "Account created": "Conta criada",
  "All data deleted": "Todos os dados eliminados",
  "Checking…": "A verificar…",
  "Data exported": "Dados exportados",
  "Invalid recovery code": "Código de recuperação inválido",
  "New recovery codes made": "Novos códigos de recuperação gerados",
  "Newest first.": "Mais recentes primeiro.",
  "Not yet": "Ainda não",
  "Other devices signed out": "Sessão terminada nos outros dispositivos",
  "Password changed": "Palavra-passe alterada",
  "Password confirmation failed": "Confirmação da palavra-passe falhou",
  "Password confirmed": "Palavra-passe confirmada",
  "Password reset with a recovery code": "Palavra-passe reposta com um código de recuperação",
  "Password reset by the owner": "Palavra-passe reposta pelo proprietário",
  "Public address removed": "Endereço público removido",
  "Public address set": "Endereço público definido",
  "Request from another site refused": "Pedido de outro site recusado",
  "Request without sign-in refused": "Pedido sem sessão iniciada recusado",
  "Saved. Opening the app from Umbrel now goes to this address.": "Guardado. Abrir a app a partir do Umbrel leva agora a este endereço.",
  "Settings changed": "Definições alteradas",
  "Sign-in paused after wrong passwords": "Início de sessão suspenso após palavras-passe erradas",
  "Sign-in slowed down after wrong passwords": "Início de sessão abrandado após palavras-passe erradas",
  "Signed in": "Sessão iniciada",
  "Signed out": "Sessão terminada",
  "Something deleted": "Algo foi eliminado",
  "Wrong password": "Palavra-passe errada",
  "Security log": "Registo de segurança",
  "Export": "Exportar",
  "Try again": "Tentar novamente",
  "· {n} left": "· restam {n}",
  "{n} left": "restam {n}",
  "Change password": "Alterar palavra-passe",
  "Current password": "Palavra-passe atual",
  "Recovery codes": "Códigos de recuperação",
  "Make new codes": "Gerar novos códigos",
  "If you forget your password, a recovery code lets you set a new one. Making new codes cancels the old ones.": "Se se esquecer da palavra-passe, um código de recuperação permite definir uma nova. Gerar novos códigos anula os anteriores.",
  "If you forget your password, one of these codes lets you set a new one. There's no email reset.": "Se se esquecer da palavra-passe, um destes códigos permite definir uma nova. Não há reposição por e-mail.",
  "Use one of the recovery codes you saved when you created your account. Each code works once.": "Use um dos códigos de recuperação que guardou ao criar a conta. Cada código funciona uma vez.",
  "At least 12 characters; a few words strung together is easy to remember and hard to guess. Any characters are fine.": "Pelo menos 12 caracteres; algumas palavras seguidas são fáceis de lembrar e difíceis de adivinhar. Qualquer carácter é aceite.",
  "At least 8 characters; a few words strung together is easy to remember and hard to guess. Any characters are fine.": "Pelo menos 8 caracteres; algumas palavras seguidas são fáceis de lembrar e difíceis de adivinhar. Qualquer carácter é aceite.",
  "Signed-in devices": "Dispositivos com sessão iniciada",
  "Sign out other devices": "Terminar sessão nos outros dispositivos",
  "this device": "este dispositivo",
  "When": "Quando",
  "What": "O quê",
  "From": "De",
  "Nothing yet.": "Ainda nada.",
  "Newer": "Mais recentes",
  "Older": "Mais antigos",
  "Everything as JSON": "Tudo em JSON",
  "Delete all data": "Eliminar todos os dados",
  "Your data": "Os seus dados",
  "General": "Geral",
  "Connections": "Ligações",
  "Data": "Dados",
  "everyone's": "de todos",
  "1 device": "1 dispositivo",
  "{n} devices": "{n} dispositivos",
  "Show more": "Mostrar mais",
  "Simpler Settings": "Definições mais simples",
  "Settings is split into four tabs: General, Connections, Account and Data.": "As Definições estão divididas em quatro separadores: Geral, Ligações, Conta e Dados.",
  "Settings has four tabs: General for what the app does, Connections for APIs, Pocket ID and the public address, Account for your password, devices and people, and Data for the activity log and your data.": "As Definições têm quatro separadores: Geral para o que a app faz, Ligações para as APIs, o Pocket ID e o endereço público, Conta para a sua palavra-passe, dispositivos e pessoas, e Dados para o registo de atividade e os seus dados.",
  "Signed-in devices fold into one line with how many there are; open it to see the list.": "Os dispositivos com sessão iniciada ficam numa só linha com quantos são; abra-a para ver a lista.",
  "The activity log has its own section under Data and shows 10 events at a time.": "O registo de atividade tem a sua própria secção em Dados e mostra 10 eventos de cada vez.",
  "Sign-ins, password changes and other security events, newest first.": "Inícios de sessão, alterações de palavra-passe e outros eventos de segurança, os mais recentes primeiro.",
  "The two new passwords don't match": "As duas novas palavras-passe não coincidem",
  "Password changed. Other devices are signed out.": "Palavra-passe alterada. Os outros dispositivos terminaram a sessão.",
  "Name": "Nome",
  "Note (optional)": "Nota (opcional)",
  "Address": "Endereço",
  "Open the app through this address when it's opened from Umbrel": "Abrir a app por este endereço quando é aberta a partir do Umbrel",
  "If you publish this app on your own domain (for example with a Cloudflare tunnel), enter that address. With the option on, opening the app from Umbrel or another local link takes you there. If the tunnel is ever down, add": "Se publicar esta app no seu próprio domínio (por exemplo com um túnel Cloudflare), introduza esse endereço. Com a opção ativa, abrir a app a partir do Umbrel ou de outra ligação local leva-o para lá. Se o túnel estiver em baixo, acrescente",
  "to the local address to stay on your network, e.g.": "ao endereço local para ficar na sua rede, por ex.",
  "Choose a username": "Escolha um nome de utilizador",
  "Lost your recovery codes too?": "Também perdeu os códigos de recuperação?",
  "Wrong username or password.": "Nome de utilizador ou palavra-passe incorretos.",
  "Please sign in.": "Inicie sessão.",
  "Too many attempts. Try again later.": "Demasiadas tentativas. Tente mais tarde.",
  // AI countdown (components/kit/ai-countdown.tsx)
  "About {x} left": "Cerca de {x} em falta",
  "Almost done…": "Quase pronto…",
  "Taking longer than usual…": "Está a demorar mais do que o costume…",
  "Working out how long this takes…": "A calcular quanto tempo demora…",
  "{x} min": "{x} min",
  "{x} s": "{x} s",
  "AI progress": "Progresso da IA",
  // Sign in with Pocket ID (lib/auth.tsx, components/sso.tsx, components/people.tsx, security/sso.ts)
  "Pocket ID": "Pocket ID",
  "Sign in with Pocket ID": "Iniciar sessão com o Pocket ID",
  "Pocket ID sign-in was cancelled.": "O início de sessão com o Pocket ID foi cancelado.",
  "Pocket ID sign-in didn't work. Try again, or sign in with your password.": "O início de sessão com o Pocket ID não funcionou. Tente novamente ou inicie sessão com a sua palavra-passe.",
  "That sign-in took too long or was opened in another browser. Try again.": "Esse início de sessão demorou demasiado ou foi aberto noutro navegador. Tente novamente.",
  "Sign-in with Pocket ID isn't set up in this app.": "O início de sessão com o Pocket ID não está configurado nesta app.",
  "This Pocket ID account is already linked to another account here.": "Esta conta do Pocket ID já está associada a outra conta aqui.",
  "Pocket ID linked. Next time you can sign in with Pocket ID.": "Pocket ID associado. Da próxima vez pode iniciar sessão com o Pocket ID.",
  "Confirmed. You can carry on.": "Confirmado. Pode continuar.",
  "Sign in again": "Inicie sessão novamente",
  "That Pocket ID sign-in has expired. Sign in with Pocket ID again.": "Esse início de sessão com o Pocket ID expirou. Inicie sessão com o Pocket ID novamente.",
  "An admin of this app needs to approve your account. Once they have, sign in with Pocket ID.": "Um administrador desta app tem de aprovar a sua conta. Depois disso, inicie sessão com o Pocket ID.",
  "Link Pocket ID to your account": "Associar o Pocket ID à sua conta",
  "Sign in with your {app} password once. After that, Pocket ID is enough.": "Inicie sessão uma vez com a sua palavra-passe do {app}. Depois disso, basta o Pocket ID.",
  "Sign in and link": "Iniciar sessão e associar",
  "Pocket ID isn't linked yet": "O Pocket ID ainda não está associado",
  "{name}, your Pocket ID isn't linked to an account on {app}.": "{name}, o seu Pocket ID não está associado a nenhuma conta no {app}.",
  "I already have an account here": "Já tenho uma conta aqui",
  "Use your passkey at Pocket ID. You come back to this page; then do it again within 5 minutes.": "Use a sua chave de acesso no Pocket ID. Volta a esta página; depois repita a ação nos 5 minutos seguintes.",
  "Confirm with Pocket ID": "Confirmar com o Pocket ID",
  "Pocket ID can't be reached right now. Sign in with your password, or try again later.": "Não é possível contactar o Pocket ID neste momento. Inicie sessão com a sua palavra-passe ou tente mais tarde.",
  "This Pocket ID sign-in has expired. Sign in with Pocket ID again.": "Este início de sessão com o Pocket ID expirou. Inicie sessão com o Pocket ID novamente.",
  "This Pocket ID sign-in has expired. Link it from Settings instead.": "Este início de sessão com o Pocket ID expirou. Associe-o nas Definições.",
  "You sign in only with Pocket ID, so it can't be unlinked. Ask an admin to set a password for you first.": "Só inicia sessão com o Pocket ID, por isso não o pode desassociar. Peça primeiro a um administrador que lhe defina uma palavra-passe.",
  "Fill in the address, the client ID and the client secret to switch this on.": "Preencha o endereço, o ID de cliente e o segredo de cliente para ativar esta opção.",
  "Enter addresses like https://id.example.com (http or https, no user name or password).": "Introduza endereços como https://id.example.com (http ou https, sem nome de utilizador nem palavra-passe).",
  "Signs in with Pocket ID": "Inicia sessão com o Pocket ID",
  "Unlink Pocket ID": "Desassociar o Pocket ID",
  "Pocket ID unlinked": "Pocket ID desassociado",
  "Pocket ID linked": "Pocket ID associado",
  "Signed in with Pocket ID": "Sessão iniciada com o Pocket ID",
  "Pocket ID sign-in refused": "Início de sessão com o Pocket ID recusado",
  "Sign in with a passkey (Face ID, fingerprint or your phone) through Pocket ID, your own sign-in server. Your account, role and data here stay as they are.": "Inicie sessão com uma chave de acesso (Face ID, impressão digital ou o seu telemóvel) através do Pocket ID, o seu próprio servidor de início de sessão. A sua conta, o seu papel e os seus dados aqui ficam como estão.",
  "Your account is linked. You can sign in with Pocket ID.": "A sua conta está associada. Pode iniciar sessão com o Pocket ID.",
  "Unlink": "Desassociar",
  "Link your Pocket ID once; after that, Sign in with Pocket ID opens this account.": "Associe o seu Pocket ID uma vez; depois disso, Iniciar sessão com o Pocket ID abre esta conta.",
  "Link Pocket ID": "Associar o Pocket ID",
  "Connect to Pocket ID (admins)": "Ligar ao Pocket ID (administradores)",
  "In Pocket ID, open Settings → OIDC Clients → Add OIDC client.": "No Pocket ID, abra Settings → OIDC Clients → Add OIDC client.",
  "Give it this app's name and paste the callback address below. Leave “Public client” off.": "Dê-lhe o nome desta app e cole o endereço de retorno abaixo. Deixe “Public client” desligado.",
  "Copy the client ID and client secret it shows into the fields here.": "Copie o ID de cliente e o segredo de cliente que ele mostra para os campos aqui.",
  "Callback address": "Endereço de retorno",
  "Pocket ID address": "Endereço do Pocket ID",
  "The address you open Pocket ID at.": "O endereço onde abre o Pocket ID.",
  "Address inside your server (optional)": "Endereço dentro do seu servidor (opcional)",
  "How this app reaches Pocket ID directly, without going through the internet.": "Como esta app chega diretamente ao Pocket ID, sem passar pela internet.",
  "Client ID": "ID de cliente",
  "Client secret": "Segredo de cliente",
  "Saved. Leave empty to keep it.": "Guardado. Deixe vazio para o manter.",
  "Show “Sign in with Pocket ID” on the sign-in page": "Mostrar “Iniciar sessão com o Pocket ID” na página de início de sessão",
  "{n} person linked": "{n} pessoa associada",
  "{n} people linked": "{n} pessoas associadas",
  "Saved. Sign in with Pocket ID is on.": "Guardado. O início de sessão com o Pocket ID está ativo.",
  "Saved. Sign in with Pocket ID is off.": "Guardado. O início de sessão com o Pocket ID está desligado.",
  "Sign in with a passkey through Pocket ID, your own sign-in server.": "Inicie sessão com uma chave de acesso através do Pocket ID, o seu próprio servidor de início de sessão.",
  "Sign in with Pocket ID: one passkey (Face ID, fingerprint or your phone) through your own Pocket ID server opens the app. Your account, role and data here stay as they are, and your password keeps working.": "Iniciar sessão com o Pocket ID: uma chave de acesso (Face ID, impressão digital ou o seu telemóvel) através do seu próprio servidor Pocket ID abre a app. A sua conta, o seu papel e os seus dados aqui ficam como estão, e a sua palavra-passe continua a funcionar.",
  "Link your Pocket ID once in Settings → Pocket ID, or on the sign-in page by entering your password once. Accounts are never matched by name or email.": "Associe o seu Pocket ID uma vez em Definições → Pocket ID, ou na página de início de sessão introduzindo a sua palavra-passe uma vez. As contas nunca são associadas pelo nome ou pelo email.",
  "Someone new can sign in with Pocket ID and ask for an account; an admin approves it in Settings → People, as before. People who only use Pocket ID confirm critical actions with their passkey.": "Uma pessoa nova pode iniciar sessão com o Pocket ID e pedir uma conta; um administrador aprova-a em Definições → Pessoas, como antes. Quem só usa o Pocket ID confirma as ações críticas com a sua chave de acesso.",
  "Admins connect the app to Pocket ID in Settings → Pocket ID. A Pocket ID sign-in lasts at most 24 hours, so someone removed in Pocket ID is out by the next day.": "Os administradores ligam a app ao Pocket ID em Definições → Pocket ID. Uma sessão iniciada com o Pocket ID dura no máximo 24 horas, por isso quem for removido do Pocket ID fica sem acesso no dia seguinte.",
  // People, account requests and the owner reset (lib/auth.tsx, components/people.tsx)
  "Request an account": "Pedir uma conta",
  "Request sent": "Pedido enviado",
  "Send request": "Enviar pedido",
  "New here?": "É novo aqui?",
  "Ask for your own account on {app}. Your data is yours: other people on the app don't see it.": "Peça a sua própria conta no {app}. Os seus dados são só seus: as outras pessoas na app não os veem.",
  "An admin of this app needs to approve your account. Once they have, sign in with the username and password you chose.": "Um administrador desta app tem de aprovar a sua conta. Depois disso, inicie sessão com o nome de utilizador e a palavra-passe que escolheu.",
  "You'll be this app's admin: you approve the accounts other people ask for.": "Vai ser o administrador desta app: aprova as contas que outras pessoas pedirem.",
  "Sign in to open {app}.": "Inicie sessão para abrir o {app}.",
  "Can't reach {app}": "Não foi possível contactar o {app}",
  "Open {app}": "Abrir o {app}",
  "Reset as the server's owner": "Repor como dono do servidor",
  "Lost your password and your recovery codes? You can still get in, by showing you control the Umbrel this app runs on.": "Perdeu a palavra-passe e os códigos de recuperação? Pode entrar na mesma, mostrando que controla o Umbrel onde esta app corre.",
  "{app} gives you a folder name. You create that folder in {app}'s data folder with Umbrel's Files app, then choose a new password here. Your data stays as it is.": "O {app} dá-lhe o nome de uma pasta. Crie essa pasta na pasta de dados do {app} com a app Ficheiros do Umbrel e depois escolha aqui uma nova palavra-passe. Os seus dados ficam como estão.",
  "Username of the account": "Nome de utilizador da conta",
  "Not the Umbrel's owner? Ask an admin of this app to set a new password for you.": "Não é o dono do Umbrel? Peça a um administrador desta app que lhe defina uma nova palavra-passe.",
  "Create this folder": "Crie esta pasta",
  "On your Umbrel, open Files.": "No seu Umbrel, abra Ficheiros.",
  "Go to Apps → {folder} → data.": "Vá a Apps → {folder} → data.",
  "Make a new folder with exactly the name above.": "Crie uma nova pasta com exatamente o nome acima.",
  "Come back here and choose the new password.": "Volte aqui e escolha a nova palavra-passe.",
  "Do this within {n} minutes, and keep this page open.": "Faça-o nos próximos {n} minutos e mantenha esta página aberta.",
  "Confirm password": "Confirmar palavra-passe",
  "Enter the new password.": "Introduza a nova palavra-passe.",
  "Enter the username of the account to reset.": "Introduza o nome de utilizador da conta a repor.",
  "Nothing to change.": "Nada a alterar.",
  "Only an admin can do this.": "Só um administrador pode fazer isto.",
  "Please confirm your password to continue.": "Confirme a sua palavra-passe para continuar.",
  "Please enter your password.": "Introduza a sua palavra-passe.",
  "Please fill in all fields.": "Preencha todos os campos.",
  "Please fill in both passwords.": "Preencha as duas palavras-passe.",
  "Recovery failed. Check the username and recovery code.": "A recuperação falhou. Verifique o nome de utilizador e o código de recuperação.",
  "Sign-in failed. Check your username and password. After repeated failures the account locks; a recovery code unlocks it.": "O início de sessão falhou. Verifique o nome de utilizador e a palavra-passe. Após várias falhas a conta é bloqueada; um código de recuperação desbloqueia-a.",
  "That password is not correct.": "Essa palavra-passe não está correta.",
  "That username is taken.": "Esse nome de utilizador já existe.",
  "There are too many account requests waiting. Try again later.": "Há demasiados pedidos de conta à espera. Tente mais tarde.",
  "There must always be at least one admin.": "Tem de haver sempre pelo menos um administrador.",
  "This account is turned off. Ask an admin to turn it back on.": "Esta conta está desativada. Peça a um administrador que a volte a ativar.",
  "This app is already set up. Please sign in.": "Esta app já está configurada. Inicie sessão.",
  "This app isn't set up yet. Create the first account instead.": "Esta app ainda não está configurada. Crie primeiro a conta inicial.",
  "This app isn't taking account requests. Ask an admin to make you an account.": "Esta app não está a aceitar pedidos de conta. Peça a um administrador que lhe crie uma conta.",
  "This reset has expired or isn't valid. Start again.": "Esta reposição expirou ou não é válida. Comece de novo.",
  "This reset isn't available here.": "Esta reposição não está disponível aqui.",
  "Use letters, digits, dot, dash, underscore or @.": "Use letras, algarismos, ponto, hífen, sublinhado ou @.",
  "You can't change your own role or turn off your own account.": "Não pode alterar a sua própria função nem desativar a sua própria conta.",
  "You can't remove yourself.": "Não se pode remover a si próprio.",
  "Your account request is waiting for an admin to approve it. Try again later.": "O seu pedido de conta está à espera da aprovação de um administrador. Tente mais tarde.",
  "Your current password is not correct.": "A sua palavra-passe atual não está correta.",
  "The folder \"{x}\" isn't in the app's data folder yet. Create it, then try again.": "A pasta \"{x}\" ainda não está na pasta de dados da app. Crie-a e tente de novo.",
  "There's no account called \"{x}\". Start again with the right username.": "Não há nenhuma conta chamada \"{x}\". Comece de novo com o nome de utilizador certo.",
  "This app holds up to {n} people.": "Esta app comporta até {n} pessoas.",
  "People": "Pessoas",
  "Everyone has their own data and sees only that. Admins approve account requests and manage people.": "Cada pessoa tem os seus próprios dados e só vê esses. Os administradores aprovam pedidos de conta e gerem as pessoas.",
  "Add person": "Adicionar pessoa",
  "Add a person": "Adicionar uma pessoa",
  "Waiting for approval": "À espera de aprovação",
  "Asked on {x}": "Pedido em {x}",
  "Approve": "Aprovar",
  "Turn down": "Recusar",
  "admin": "administrador",
  "you": "você",
  "turned off": "desativada",
  "locked": "bloqueada",
  "Last seen {x}": "Visto pela última vez em {x}",
  "Since {x}": "Desde {x}",
  "Actions": "Ações",
  "Make admin": "Tornar administrador",
  "Make regular user": "Tornar utilizador normal",
  "Turn off": "Desativar",
  "Turn on": "Ativar",
  "Set a new password": "Definir uma nova palavra-passe",
  "People can ask for an account on the sign-in page": "As pessoas podem pedir uma conta na página de início de sessão",
  "Requests wait here until an admin approves them.": "Os pedidos ficam aqui até um administrador os aprovar.",
  "Remove {x}?": "Remover {x}?",
  "Everything that is theirs in this app is deleted too. This can't be undone.": "Tudo o que é dessa pessoa nesta app também é eliminado. Não pode ser anulado.",
  "Give them the username and password. At their first sign-in they get their own recovery codes.": "Dê-lhe o nome de utilizador e a palavra-passe. No primeiro início de sessão recebe os seus próprios códigos de recuperação.",
  "At least 12 characters. They can change it later in Settings.": "Pelo menos 12 caracteres. Pode alterá-la mais tarde nas Definições.",
  "Admin (approves requests and manages people)": "Administrador (aprova pedidos e gere as pessoas)",
  "New password for {x}": "Nova palavra-passe para {x}",
  "For someone who lost their password and recovery codes. It also unlocks the account.": "Para quem perdeu a palavra-passe e os códigos de recuperação. Também desbloqueia a conta.",
  "Set password": "Definir palavra-passe",
  "Person added": "Pessoa adicionada",
  "Approved": "Aprovado",
  "Request turned down": "Pedido recusado",
  "Removed": "Removido",
  "Now an admin": "Agora é administrador",
  "Now a regular user": "Agora é utilizador normal",
  "Turned off": "Desativada",
  "Turned on": "Ativada",
  "Account requests are on": "Pedidos de conta ativados",
  "Account requests are off": "Pedidos de conta desativados",
  "New password set. They're signed out everywhere.": "Nova palavra-passe definida. A sessão foi terminada em todo o lado.",
  "Account requested": "Conta pedida",
  "Account request turned down": "Pedido de conta recusado",
  "Person removed": "Pessoa removida",
  "Password set by an admin": "Palavra-passe definida por um administrador",
  "Password reset by the server's owner": "Palavra-passe reposta pelo dono do servidor",
  "Account request approved": "Pedido de conta aprovado",
  "Someone's role or access changed": "A função ou o acesso de alguém mudou",
  "Owner password reset started": "Reposição da palavra-passe pelo dono iniciada",
  "Access refused": "Acesso recusado",
});
