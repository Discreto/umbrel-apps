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
  "See all": "Ver tudo",
  "Close": "Fechar",
  "Cancel": "Cancelar",
  "Save": "Guardar",
  "Delete": "Eliminar",
  "Remove": "Remover",
  "Edit": "Editar",
  "Add": "Adicionar",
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
