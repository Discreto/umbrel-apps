"use strict";
// Small DOM helpers. Text is always set with textContent; no innerHTML anywhere [A05-3].

window.UI = (() => {
  function h(tag, attrs, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k === "class") el.className = v;
      else if (k === "text") el.textContent = v;
      else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v);
      else if (k === "href" || k === "src") el.setAttribute(k, safeUrl(v, k));
      else el.setAttribute(k, v === true ? "" : String(v));
    }
    append(el, children);
    return el;
  }
  function append(el, children) {
    for (const c of children.flat(Infinity)) {
      if (c === null || c === undefined || c === false) continue;
      el.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
    }
    return el;
  }
  // Only our own paths, or https links to other sites.
  function safeUrl(v, kind) {
    const s = String(v);
    if (s.startsWith("/") && !s.startsWith("//")) return s;
    if (kind === "src" && /^(icon\.svg)$/.test(s)) return s;
    // Only the test page's own app icon, as a base64 SVG image (never from upstream data).
    if (kind === "src" && s === window.STREAMSCOUT_ICON && /^data:image\/svg\+xml;base64,[A-Za-z0-9+/=]+$/.test(s)) return s;
    try { const u = new URL(s); if (u.protocol === "https:") return u.toString(); } catch { /* fall through */ }
    return "about:blank";
  }
  // A <form> whose submit runs `handler` from button clicks and Enter in fields, without relying on
  // native form submission (some embedded viewers block it). Runs once per action.
  function form(attrs, handler, ...children) {
    const el = h("form", { ...attrs, novalidate: true }, ...children);
    let running = false;
    const run = async (ev) => {
      if (ev) ev.preventDefault();
      if (running) return;
      running = true;
      try { await handler(); } finally { running = false; }
    };
    el.addEventListener("submit", run);
    el.addEventListener("click", (ev) => {
      const b = ev.target.closest("button");
      if (b && el.contains(b) && (b.getAttribute("type") || "submit") === "submit") run(ev);
    });
    el.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter" && ev.target.tagName === "INPUT" && !["checkbox", "radio", "button", "submit"].includes(ev.target.type)) run(ev);
    });
    return el;
  }

  function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }
  function replace(el, ...children) { return append(clear(el), children); }

  const regionNames = (() => { try { return new Intl.DisplayNames(["en"], { type: "region" }); } catch { return null; } })();
  const countryName = (c) => { try { return (regionNames && regionNames.of(c)) || c; } catch { return c; } };
  const flag = (c) => (/^[A-Z]{2}$/.test(c) ? String.fromCodePoint(...[...c].map((ch) => 0x1f1e6 + ch.charCodeAt(0) - 65)) : "");
  // Dates as "28 Nov 2026" (the design baseline's style), independent of the browser's locale.
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const dateLabel = (iso) => (typeof iso === "string" && /^\d{4}-\d{2}-\d{2}/.test(iso) ? `${+iso.slice(8, 10)} ${MONTHS[+iso.slice(5, 7) - 1]} ${iso.slice(0, 4)}` : "–");
  const monthOf = (iso) => `${MONTH_NAMES[+iso.slice(5, 7) - 1]} ${iso.slice(0, 4)}`;
  const pad = (n) => String(n).padStart(2, "0");
  const fmtDay = (ms) => { const d = new Date(ms); return Number.isNaN(d.getTime()) ? "–" : `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`; };
  const fmtDate = (ms) => { const d = new Date(ms); return Number.isNaN(d.getTime()) ? "–" : `${fmtDay(ms)}, ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const icon = (name, size, cls) => window.ICONS(name, size, cls);

  // Segmented control (Light / Dark / System, All / Mine …). options: [[value, label], …]
  function segmented(value, options, onChange, label) {
    const el = h("div", { class: "segmented", role: "group", "aria-label": label || null });
    const paint = (v) => { for (const b of el.children) b.setAttribute("aria-pressed", String(b.dataset.v === v)); };
    for (const [v, l] of options) el.appendChild(h("button", { type: "button", "data-v": v, onclick: () => { paint(v); onChange(v); } }, l));
    paint(value);
    return el;
  }

  // Toasts: notify("Saved") / notify("Failed", true).
  let toastBox = null;
  function notify(text, bad = false) {
    if (!toastBox || !toastBox.isConnected) { toastBox = h("div", { class: "toasts", role: "status", "aria-live": "polite" }); document.body.appendChild(toastBox); }
    const t = h("div", { class: "toast" + (bad ? " bad" : "") }, icon(bad ? "x" : "check", 16), h("span", { text }));
    toastBox.appendChild(t);
    setTimeout(() => t.remove(), bad ? 6000 : 3000);
  }

  // Small popover menu anchored to a button. items: [{ label, icon, checked, onclick }] or "-" or { heading }.
  let openMenu = null;
  function menu(anchor, items) {
    if (openMenu) { const was = openMenu.anchor; openMenu.close(); if (was === anchor) return; }
    const el = h("div", { class: "menu", role: "menu" }, items.map((it) => (it === "-" ? h("hr")
      : it.heading ? h("div", { class: "menu-label", text: it.heading })
      : h("button", { type: "button", role: "menuitemradio", "aria-checked": String(Boolean(it.checked)), onclick: () => { close(); it.onclick(); } },
        it.icon ? icon(it.icon, 16) : null, it.label, it.checked ? icon("check", 16, "tick") : null))));
    document.body.appendChild(el);
    const r = anchor.getBoundingClientRect();
    const wide = innerWidth >= 1024;
    el.style.top = `${Math.min(wide ? r.top : r.bottom + 6, innerHeight - el.offsetHeight - 8)}px`;
    el.style.left = `${wide ? r.right + 8 : Math.max(8, Math.min(r.right - el.offsetWidth, innerWidth - el.offsetWidth - 8))}px`;
    const away = (ev) => { if (!el.contains(ev.target) && !anchor.contains(ev.target)) close(); };
    const esc = (ev) => { if (ev.key === "Escape") { close(); anchor.focus(); } };
    function close() { el.remove(); document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); openMenu = null; }
    setTimeout(() => { document.addEventListener("mousedown", away); document.addEventListener("keydown", esc); });
    openMenu = { anchor, close };
    const first = el.querySelector("button"); if (first) first.focus();
  }

  // Every ISO 3166-1 alpha-2 country and territory, for the country dropdowns.
  const COUNTRIES = Object.freeze((
    "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ " +
    "CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR " +
    "GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO " +
    "JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR " +
    "MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO " +
    "RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV " +
    "TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS XK YE YT ZA ZM ZW"
  ).split(" "));
  const countryOptions = (codes = COUNTRIES) => codes
    .map((c) => ({ value: c, label: countryName(c), icon: flag(c), hint: c }))
    .sort((a, b) => a.label.localeCompare(b.label, "en", { sensitivity: "base" }));

  // Searchable dropdown. multiple=false: pick one (like <select>); multiple=true: tick many.
  // options: [{ value, label, icon?, img?, hint? }]. onChange(selectedValues) fires on every change.
  let openPanel = null;
  document.addEventListener("click", (ev) => { if (openPanel && !openPanel.root.contains(ev.target)) openPanel.close(); });
  document.addEventListener("keydown", (ev) => { if (ev.key === "Escape" && openPanel) { const b = openPanel.button; openPanel.close(); b.focus(); } });
  function dropdown({ id, options = [], selected = [], multiple = false, placeholder = "Choose…", searchPlaceholder = "Type to filter…", onChange, summary }) {
    let opts = options;
    const chosen = new Set(selected);
    const button = h("button", { class: "dd-btn", type: "button", id, "aria-haspopup": "listbox", "aria-expanded": "false" });
    const search = h("input", { type: "search", class: "dd-search", placeholder: searchPlaceholder, autocomplete: "off", "aria-label": searchPlaceholder });
    const list = h("div", { class: "dd-list", role: "listbox", "aria-multiselectable": multiple ? "true" : null });
    const actions = multiple ? h("div", { class: "dd-actions" },
      h("button", { class: "btn ghost sm", type: "button", onclick: () => { chosen.clear(); changed(); } }, "Clear")) : null;
    const panel = h("div", { class: "dd-panel", hidden: true }, search, list, actions);
    const root = h("div", { class: "dd" + (multiple ? " multi" : "") }, button, panel);
    const label = (v) => { const o = opts.find((x) => x.value === v); return o ? o.label : v; };
    const paintButton = () => {
      const vals = [...chosen];
      let text;
      if (summary) text = summary(vals);
      else if (!vals.length) text = placeholder;
      else if (!multiple) { const o = opts.find((x) => x.value === vals[0]); text = o ? `${o.icon ? o.icon + " " : ""}${o.label}` : vals[0]; }
      else text = vals.length <= 2 ? vals.map(label).join(", ") : `${vals.slice(0, 2).map(label).join(", ")} +${vals.length - 2}`;
      replace(button, h("span", { class: "dd-text" + (vals.length ? "" : " muted"), text }), icon("chevron-down", 16));
    };
    const renderList = () => {
      const q = search.value.trim().toLowerCase();
      const items = opts
        .filter((o) => !q || o.label.toLowerCase().includes(q) || String(o.hint || "").toLowerCase() === q || String(o.value).toLowerCase() === q)
        .sort((a, b) => (multiple ? chosen.has(b.value) - chosen.has(a.value) : 0))
        .slice(0, 500);
      replace(list, items.map((o) => {
        const on = chosen.has(o.value);
        return h("button", { class: "dd-opt" + (on ? " on" : ""), type: "button", role: "option", "aria-selected": String(on), onclick: () => pick(o.value) },
          multiple ? h("span", { class: "dd-check", "aria-hidden": "true" }, on ? icon("check", 12) : null) : null,
          o.img ? h("img", { src: o.img, alt: "", loading: "lazy" }) : o.icon ? h("span", { class: "dd-icon", text: o.icon }) : null,
          h("span", { class: "dd-label", text: o.label }),
          o.hint ? h("span", { class: "dd-hint", text: o.hint }) : null,
          !multiple && on ? icon("check", 16, "dd-tick") : null);
      }), items.length ? null : h("p", { class: "muted dd-empty", text: "Nothing matches." }));
    };
    function changed() { paintButton(); renderList(); if (onChange) onChange([...chosen]); }
    function pick(v) {
      if (multiple) { if (chosen.has(v)) chosen.delete(v); else chosen.add(v); changed(); search.focus(); }
      else { chosen.clear(); chosen.add(v); close(); changed(); button.focus(); }
    }
    function open() {
      if (openPanel && openPanel.root !== root) openPanel.close();
      panel.hidden = false; button.setAttribute("aria-expanded", "true"); search.value = ""; renderList();
      openPanel = { root, button, close }; search.focus();
    }
    function close() { panel.hidden = true; button.setAttribute("aria-expanded", "false"); if (openPanel && openPanel.root === root) openPanel = null; }
    button.addEventListener("click", () => (panel.hidden ? open() : close()));
    search.addEventListener("input", renderList);
    search.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter") { ev.preventDefault(); ev.stopPropagation(); const first = list.querySelector(".dd-opt"); if (first) first.click(); }
      if (ev.key === "ArrowDown") { ev.preventDefault(); const first = list.querySelector(".dd-opt"); if (first) first.focus(); }
    });
    list.addEventListener("keydown", (ev) => {
      if (ev.key !== "ArrowDown" && ev.key !== "ArrowUp") return;
      ev.preventDefault();
      const all = [...list.querySelectorAll(".dd-opt")]; const i = all.indexOf(document.activeElement);
      const next = all[i + (ev.key === "ArrowDown" ? 1 : -1)];
      if (next) next.focus(); else if (ev.key === "ArrowUp") search.focus();
    });
    paintButton();
    return {
      el: root,
      value: () => [...chosen][0],
      values: () => [...chosen],
      set(vals) { chosen.clear(); for (const v of vals) chosen.add(v); paintButton(); if (!panel.hidden) renderList(); },
      setOptions(o) { opts = o; paintButton(); if (!panel.hidden) renderList(); },
    };
  }

  return { h, form, append, clear, replace, countryName, flag, fmtDate, fmtDay, dateLabel, monthOf, icon, segmented, notify, menu, COUNTRIES, countryOptions, dropdown };
})();
