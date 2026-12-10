// The queue page: reads /status.json every 3 seconds and shows it. Text only (textContent), never HTML [A05-3].
"use strict";
const TEXT = {
  "en-GB": {
    lead: "One line for Ollama: your apps' AI requests take turns, and each app can see who is ahead.",
    now: "Now", waiting: "Waiting", idle: "Ollama is free.", none: "Nobody is waiting.",
    running: "running for {t}", queued: "waiting for {t}", up: "Ollama is answering.", down: "Ollama isn't answering. Start the Ollama app.",
    offline: "Can't reach AI Queue.", s: "{n} s", m: "{n} min", h: "{h} h {m} min",
  },
  "pt-PT": {
    lead: "Uma só fila para o Ollama: os pedidos de IA das suas aplicações esperam pela sua vez, e cada aplicação vê quem está à frente.",
    now: "Agora", waiting: "Em espera", idle: "O Ollama está livre.", none: "Ninguém está à espera.",
    running: "a correr há {t}", queued: "à espera há {t}", up: "O Ollama está a responder.", down: "O Ollama não está a responder. Inicie a aplicação Ollama.",
    offline: "Não é possível contactar o AI Queue.", s: "{n} s", m: "{n} min", h: "{h} h {m} min",
  },
};
let lang = localStorage.getItem("ai-queue.lang") === "pt-PT" ? "pt-PT" : (localStorage.getItem("ai-queue.lang") ? "en-GB" : (navigator.language || "").toLowerCase().startsWith("pt") ? "pt-PT" : "en-GB");
let last = null;
const t = (k, v = {}) => TEXT[lang][k].replace(/\{(\w+)\}/g, (_, x) => String(v[x] ?? ""));
const dur = (s) => (s < 60 ? t("s", { n: s }) : s < 3600 ? t("m", { n: Math.floor(s / 60) }) : t("h", { h: Math.floor(s / 3600), m: Math.floor((s % 3600) / 60) }));
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
function row(pos, r, key) {
  const d = el("div", "row");
  d.append(el("div", "pos", pos));
  const who = el("div", "who"); who.append(el("b", "", r.app)); if (r.model) who.append(el("span", "", r.model));
  d.append(who, el("div", "time", t(key, { t: dur(r.seconds) })));
  return d;
}
function render() {
  document.documentElement.lang = lang;
  document.querySelectorAll("[data-t]").forEach((e) => { e.textContent = t(e.dataset.t); });
  document.querySelectorAll("[data-lang]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.lang === lang)));
  const run = document.getElementById("running"), wait = document.getElementById("waiting"), foot = document.getElementById("ollama");
  run.replaceChildren(); wait.replaceChildren(); foot.replaceChildren();
  if (!last) { foot.append(el("span", "dot bad"), t("offline")); return; }
  run.append(last.running ? row("▶", last.running, "running") : el("p", "empty", t("idle")));
  if (last.waiting.length) last.waiting.forEach((r, i) => wait.append(row(String(i + 1), r, "queued"))); else wait.append(el("p", "empty", t("none")));
  foot.append(el("span", last.ollama ? "dot ok" : "dot bad"), t(last.ollama ? "up" : "down"));
}
async function poll() {
  try { const r = await fetch("/status.json", { cache: "no-store" }); last = r.ok ? await r.json() : null; } catch { last = null; }
  render();
}
document.addEventListener("DOMContentLoaded", () => {
  document.querySelectorAll("[data-lang]").forEach((b) => b.addEventListener("click", () => { lang = b.dataset.lang; localStorage.setItem("ai-queue.lang", lang); render(); }));
  render(); poll(); setInterval(poll, 3000);
});
