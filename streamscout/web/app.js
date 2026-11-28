"use strict";
// StreamScout front end. All data from the server or upstream is rendered as text, never HTML.
// Layout and look follow the My Finances design baseline: icon rail + breadcrumb bar on a computer,
// top bar + tab bar on a phone, content in cards, Light / Dark / System.

(() => {
  const { h, form: uiForm, replace, countryName, flag, fmtDate, dateLabel, monthOf, icon, segmented, notify, menu, dropdown, countryOptions } = window.UI;
  const RELEASES = window.RELEASES;
  const LATEST = RELEASES[0];
  const TEST_PAGE = window.STREAMSCOUT_TEST_PAGE === true; // set only by the standalone test page
  const APP = { name: "StreamScout", id: "streamscout" };
  const key = (name) => `${APP.id}-${name}`;
  const root = document.getElementById("root");
  const ICON_URL = window.STREAMSCOUT_ICON || "icon.svg"; // the one-file test page passes a data: URL

  // Main screens, in rail / tab-bar order. What's new, Appearance and Sign out sit at the bottom of the rail.
  const NAV = [
    { id: "search", label: "Search", icon: "search" },
    { id: "prefs", label: "Preferences", icon: "sliders-horizontal" },
    ...(TEST_PAGE ? [] : [{ id: "security", label: "Security", icon: "shield" }]),
  ];
  const TITLES = { search: "Search", prefs: "Preferences", security: "Security", whatsnew: "What's new" };
  const HOME = "search";

  const state = { settings: null, me: null, lastReport: null, lastQuery: "", lastResults: null, vpns: null,
    // Report filters (dropdowns above the table). countries: "vpn" | "all" | a country code; services: "all" | "mine" | a service name.
    filter: { countries: "vpn", services: "all" } };

  // ---------- browser storage (per-device conveniences only) ----------
  const store = {
    get(k) { try { return localStorage.getItem(key(k)); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(key(k), v); } catch { /* private mode */ } },
  };

  // ---------- theme: Light / Dark / System ----------
  const media = window.matchMedia ? matchMedia("(prefers-color-scheme: dark)") : null;
  const themeChoice = () => { const t = store.get("theme"); return t === "light" || t === "dark" ? t : "system"; };
  const isDark = () => document.documentElement.classList.contains("dark");
  function applyTheme() {
    const c = themeChoice();
    document.documentElement.classList.toggle("dark", c === "dark" || (c === "system" && Boolean(media && media.matches)));
    document.querySelectorAll(".theme-btn").forEach((b) => replace(b, icon(isDark() ? "moon" : "sun", 18)));
  }
  function setTheme(c) { store.set("theme", c); applyTheme(); }
  if (media) media.addEventListener("change", () => { if (themeChoice() === "system") applyTheme(); });
  function themeMenu(ev) {
    const c = themeChoice();
    menu(ev.currentTarget, [{ heading: "Appearance" }, "-",
      { label: "Light", icon: "sun", checked: c === "light", onclick: () => setTheme("light") },
      { label: "Dark", icon: "moon", checked: c === "dark", onclick: () => setTheme("dark") },
      { label: "System", icon: "monitor", checked: c === "system", onclick: () => setTheme("system") }]);
  }

  // ---------- API ----------
  class ApiError extends Error { constructor(msg, status, code) { super(msg); this.status = status; this.code = code; } }
  async function api(path, { method = "GET", body } = {}) {
    const opts = { method, credentials: "same-origin", headers: { Accept: "application/json" } };
    if (body !== undefined) { opts.headers["Content-Type"] = "application/json"; opts.body = JSON.stringify(body); }
    let res;
    try { res = await fetch(path, opts); } catch { throw new ApiError("Can't reach StreamScout. Check your connection.", 0); }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (res.status === 401 && data.code === "auth") { boot(); throw new ApiError("Signed out.", 401, "auth"); }
      const ref = data.requestId ? ` (ref ${data.requestId})` : "";
      throw new ApiError((data.error || `Error ${res.status}`) + (res.status >= 500 ? ref : ""), res.status, data.code);
    }
    return data;
  }
  // Runs a critical action; if the server asks for the password again, ask and retry once.
  async function withReauth(fn) {
    try { return await fn(); }
    catch (e) {
      if (e.code !== "reauth") throw e;
      const ok = await askPassword();
      if (!ok) throw new ApiError("Cancelled.", 0, "cancelled");
      return fn();
    }
  }
  function askPassword() {
    return new Promise((resolve) => {
      const err = h("div");
      const pw = h("input", { type: "password", autocomplete: "current-password", id: "reauth-pw" });
      const dlg = h("dialog", { "aria-labelledby": "reauth-title" }, h("div", { class: "dlg" },
        h("div", {}, h("h3", { id: "reauth-title", text: "Confirm your password" }),
          h("p", { class: "sub", text: "For your safety, this action needs your password again." })),
        field("reauth-pw", "Password", pw), err,
        h("div", { class: "row end" },
          h("button", { class: "btn ghost", type: "button", onclick: () => { dlg.close(); dlg.remove(); resolve(false); } }, "Cancel"),
          h("button", { class: "btn primary", type: "button", onclick: submit }, "Confirm"))));
      async function submit() {
        try { await api("api/auth/reauth", { method: "POST", body: { password: pw.value } }); dlg.close(); dlg.remove(); resolve(true); }
        catch (e) { replace(err, errorBox(e)); }
      }
      pw.addEventListener("keydown", (ev) => { if (ev.key === "Enter") { ev.preventDefault(); submit(); } });
      dlg.addEventListener("cancel", () => { dlg.remove(); resolve(false); });
      document.body.appendChild(dlg);
      dlg.showModal(); pw.focus();
    });
  }

  // ---------- building blocks ----------
  const errorBox = (e) => h("div", { class: "alert err", role: "alert" }, icon("x", 16), h("span", { text: e.message || String(e) }));
  const field = (id, label, input, hint) => h("div", { class: "field" }, h("label", { class: "lbl", for: id, text: label }), input, hint ? h("div", { class: "hint", text: hint }) : null);
  const pageHeader = (title, description, action) => h("div", { class: "pagehead" },
    h("div", {}, h("h1", { text: title }), description ? h("p", { text: description }) : null), action || null);
  const section = (title, description, ...children) => h("section", { class: "card" },
    h("div", { class: "card-head" }, h("div", {}, h("h2", { class: "card-title", text: title }), description ? h("p", { class: "card-desc", text: description }) : null)),
    ...children);
  const empty = (iconName, title, text, ...actions) => h("div", { class: "empty" },
    h("div", { class: "media" }, icon(iconName, 20)), h("h3", { text: title }), h("p", { text }), actions.length ? h("div", { class: "row" }, actions) : null);
  function busy(btn, on, text) { btn.disabled = on; if (text) btn.textContent = text; }
  // "Are you sure?" by needing a second click (critical actions also ask for the password).
  function confirmButton(label, onConfirm, confirmText = "Click again to confirm") {
    let armed = false;
    const b = h("button", { class: "btn ghost danger", type: "button" }, icon("trash-2", 16), label);
    const reset = () => { armed = false; b.className = "btn ghost danger"; replace(b, icon("trash-2", 16), label); };
    b.addEventListener("click", async () => {
      if (!armed) { armed = true; b.className = "btn destructive"; b.textContent = confirmText; return; }
      b.disabled = true;
      try { await onConfirm(); } finally { if (b.isConnected) { b.disabled = false; reset(); } }
    });
    b.addEventListener("blur", () => { if (armed && !b.disabled) reset(); });
    return b;
  }

  // ---------- routing (hash routes, no library) ----------
  const VIEWS = { search: viewSearch, prefs: viewPrefs, security: viewSecurity, whatsnew: viewWhatsNew };
  const current = () => { const v = location.hash.slice(1); return Object.hasOwn(VIEWS, v) && (v !== "security" || !TEST_PAGE) ? v : HOME; };
  let shellEls = null;
  function go(view) {
    if (location.hash.slice(1) !== view) history.pushState(null, "", `#${view}`);
    route();
  }
  function route() {
    if (!shellEls) return;
    const view = current();
    for (const a of document.querySelectorAll(".navitem")) {
      if (a.dataset.view === view) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
    }
    replace(shellEls.crumb, h("a", { href: `#${HOME}`, text: TITLES[HOME], onclick: (e) => { e.preventDefault(); go(HOME); } }),
      view !== HOME ? [h("span", { class: "sep", text: "/" }), h("span", { class: "here", text: TITLES[view] })] : null);
    document.title = view === HOME ? APP.name : `${TITLES[view]} · ${APP.name}`;
    shellEls.content.scrollTop = 0;
    VIEWS[view](shellEls.page);
  }
  window.addEventListener("popstate", route);

  // ---------- shell ----------
  const logo = (cls) => h("a", { href: `#${HOME}`, class: "logo " + (cls || ""), "aria-label": `${APP.name} home`, onclick: (e) => { e.preventDefault(); go(HOME); } },
    h("img", { src: ICON_URL, alt: APP.name, width: "36", height: "36" }));
  const navItem = (n) => h("a", { class: "navitem", href: `#${n.id}`, "data-view": n.id, onclick: (e) => { e.preventDefault(); go(n.id); } },
    h("div", { class: "bar-row" }, h("div", { class: "ind" }), h("div", { class: "tile" }, icon(n.icon, 18))),
    h("span", { class: "lbl", text: n.label }));
  const unseen = () => store.get("seen-release") !== LATEST.version;
  function markSeen() { store.set("seen-release", LATEST.version); document.querySelectorAll(".wn-btn .dot").forEach((d) => d.remove()); }
  const whatsNewButton = () => h("button", { class: "btn icon wn-btn", type: "button", "aria-label": "What's new", title: "What's new", onclick: whatsNewDialog },
    icon("sparkles", 18), unseen() ? h("span", { class: "dot" }) : null);
  const themeButton = () => h("button", { class: "btn icon theme-btn", type: "button", "aria-label": "Appearance", title: "Appearance", "aria-haspopup": "menu", onclick: themeMenu }, icon(isDark() ? "moon" : "sun", 18));
  const signOutButton = () => (TEST_PAGE ? null : h("button", { class: "btn icon", type: "button", "aria-label": "Sign out", title: "Sign out", onclick: logout }, icon("log-out", 18)));

  function renderShell() {
    const page = h("div", { class: "page" });
    const crumb = h("nav", { "aria-label": "Breadcrumb" });
    const content = h("main", { class: "content", id: "main" },
      h("div", { class: "crumbs" }, crumb, h("span", { class: "muted small", text: `v${LATEST.version}` })),
      page,
      h("footer", { class: "foot" },
        "This product uses the ", h("a", { href: "https://www.themoviedb.org", target: "_blank", rel: "noopener noreferrer", text: "TMDB" }),
        " API but is not endorsed or certified by TMDB. Streaming data by ",
        h("a", { href: "https://www.justwatch.com", target: "_blank", rel: "noopener noreferrer", text: "JustWatch" }), "."));
    replace(root, h("div", { class: "shell" },
      h("aside", { class: "rail", "aria-label": "Main" },
        logo(),
        h("ul", {}, NAV.map((n) => h("li", {}, navItem(n)))),
        h("div", { class: "bottom" }, whatsNewButton(), themeButton(), signOutButton())),
      h("header", { class: "topbar" },
        h("div", { class: "side" }, whatsNewButton()),
        logo(),
        h("div", { class: "side" }, themeButton(), signOutButton())),
      content,
      h("nav", { class: "tabbar", "aria-label": "Main" }, NAV.map(navItem))));
    shellEls = { page, crumb, content };
  }

  // ---------- boot ----------
  async function boot() {
    shellEls = null;
    let status;
    try { status = await (await fetch("api/auth/status", { credentials: "same-origin" })).json(); }
    catch { return authLayout(errorBox(new Error("Can't reach StreamScout. Reload in a moment."))); }
    if (!status.setupDone) return viewSetup();
    if (!status.signedIn) return viewLogin();
    try {
      [state.me, state.settings, state.vpns] = await Promise.all([api("api/me"), api("api/settings"), api("api/vpns")]);
    } catch (e) { if (e.code !== "auth") authLayout(errorBox(e)); return; }
    renderShell();
    route();
  }
  async function logout() { try { await api("api/auth/logout", { method: "POST", body: {} }); } catch { /* ignore */ } boot(); }

  // ---------- auth views (no shell: one centred card) ----------
  function authLayout(...children) {
    replace(root, h("div", { class: "auth" }, h("div", { class: "logo" }, h("img", { src: ICON_URL, alt: APP.name, width: "48", height: "48" })), ...children));
  }
  function authCard(title, text, onSubmit, ...children) {
    return uiForm({ class: "card" }, onSubmit, h("div", {}, h("h2", { class: "card-title", text: title }), text ? h("p", { class: "card-desc", text }) : null), ...children);
  }

  function viewSetup() {
    const msg = h("div");
    const user = h("input", { type: "text", id: "su-user", autocomplete: "username", autocapitalize: "none", spellcheck: "false" });
    const pw = h("input", { type: "password", id: "su-pw", autocomplete: "new-password" });
    const pw2 = h("input", { type: "password", id: "su-pw2", autocomplete: "new-password" });
    const btn = h("button", { class: "btn primary", type: "submit" }, "Create account");
    authLayout(authCard("Create your account", "This account protects StreamScout even if Umbrel's login is switched off. Use 12 or more characters; a few random words work well.", async () => {
      replace(msg);
      if (pw.value !== pw2.value) return replace(msg, errorBox(new Error("The two passwords don't match.")));
      busy(btn, true, "Creating…");
      try {
        const r = await api("api/auth/setup", { method: "POST", body: { username: user.value, password: pw.value } });
        viewCodes(r.recoveryCodes, true);
      } catch (e) { replace(msg, errorBox(e)); busy(btn, false, "Create account"); }
    }, field("su-user", "Username", user), field("su-pw", "Password", pw), field("su-pw2", "Password again", pw2), msg, h("div", { class: "row end" }, btn)));
    user.focus();
  }

  // Shown after setup (no shell) and from Security (inside the shell).
  function viewCodes(codes, afterSetup) {
    const done = h("button", { class: "btn primary", type: "button", disabled: true, onclick: () => (afterSetup ? boot() : go("security")) }, "Continue");
    const ack = h("input", { type: "checkbox", id: "codes-ack", onchange: () => { done.disabled = !ack.checked; } });
    const card = h("div", { class: "card" },
      h("div", {}, h("h2", { class: "card-title", text: "Save your recovery codes" }),
        h("p", { class: "card-desc", text: "If you forget your password, one of these codes lets you set a new one. Each code works once. They are shown only now: store them in a password manager or print them." })),
      h("div", { class: "codes" }, codes.map((c) => h("span", { text: c }))),
      h("div", { class: "row" },
        h("button", { class: "btn outline", type: "button", onclick: async () => {
          try { await navigator.clipboard.writeText(codes.join("\n")); notify("Codes copied"); }
          catch { notify("Copy failed. Select and copy them by hand.", true); }
        } }, icon("copy", 16), "Copy codes")),
      h("label", { class: "check", for: "codes-ack" }, ack, "I've saved my recovery codes somewhere safe"),
      h("div", { class: "row end" }, done));
    if (afterSetup || !shellEls) authLayout(card);
    else replace(shellEls.page, pageHeader("Recovery codes"), card);
  }

  function viewLogin(note) {
    const msg = h("div");
    const user = h("input", { type: "text", id: "li-user", autocomplete: "username", autocapitalize: "none", spellcheck: "false" });
    const pw = h("input", { type: "password", id: "li-pw", autocomplete: "current-password" });
    const btn = h("button", { class: "btn primary", type: "submit" }, "Sign in");
    authLayout(authCard("Sign in to StreamScout", note || null, async () => {
      busy(btn, true, "Signing in…");
      try { await api("api/auth/login", { method: "POST", body: { username: user.value, password: pw.value } }); boot(); }
      catch (e) { replace(msg, errorBox(e)); busy(btn, false, "Sign in"); pw.value = ""; }
    }, field("li-user", "Username", user), field("li-pw", "Password", pw), msg,
    h("div", { class: "row between" }, h("button", { class: "btn ghost", type: "button", onclick: viewRecover }, "Forgot password?"), btn)));
    user.focus();
  }

  function viewRecover() {
    const msg = h("div");
    const user = h("input", { type: "text", id: "rc-user", autocomplete: "username", autocapitalize: "none", spellcheck: "false" });
    const code = h("input", { type: "text", id: "rc-code", autocomplete: "one-time-code", autocapitalize: "characters", spellcheck: "false" });
    const pw = h("input", { type: "password", id: "rc-pw", autocomplete: "new-password" });
    const btn = h("button", { class: "btn primary", type: "submit" }, "Set new password");
    authLayout(authCard("Use a recovery code", "This also unlocks the account and signs out every device.", async () => {
      busy(btn, true, "Checking…");
      try {
        const r = await api("api/auth/recover", { method: "POST", body: { username: user.value, code: code.value, newPassword: pw.value } });
        await boot();
        if (r.codesLeft <= 3) notify(`You have ${r.codesLeft} recovery codes left. Make new ones in Security.`);
      } catch (e) { replace(msg, errorBox(e)); busy(btn, false, "Set new password"); }
    }, field("rc-user", "Username", user), field("rc-code", "Recovery code", code), field("rc-pw", "New password", pw), msg,
    h("div", { class: "row between" }, h("button", { class: "btn ghost", type: "button", onclick: () => viewLogin() }, "Back"), btn)));
    user.focus();
  }

  // ---------- VPN ----------
  // The VPN currently chosen in Preferences: { id, name, covers(cc) } or null for "No VPN".
  function currentVpn() {
    const s = state.settings, id = s.vpnProvider;
    if (id === "none") return null;
    if (id === "custom") { const set = new Set(s.customVpnCountries); return { id, name: "My VPN", covers: (c) => set.has(c) }; }
    const v = state.vpns.vpns.find((x) => x.id === id) || state.vpns.vpns[0];
    const set = new Set(v.countries);
    return { id: v.id, name: v.name, covers: (c) => v.all || set.has(c) };
  }
  const vpnOptions = () => [
    ...state.vpns.vpns.map((v) => ({ value: v.id, label: v.name, hint: v.all ? "all countries" : `${v.countries.length} countries` })),
    ...state.vpns.special.map((v) => ({ value: v.id, label: v.name, hint: v.id === "custom" ? `${state.settings.customVpnCountries.length} countries` : "" })),
  ];
  async function saveSettings(patch) {
    state.settings = await api("api/settings", { method: "POST", body: patch });
    return state.settings;
  }

  // ---------- Search ----------
  function viewSearch(page) {
    if (!state.settings.hasTmdbKey) return viewConnect(page);
    const msg = h("div"), results = h("div"), report = h("div", { class: "page" });
    const q = h("input", { type: "search", id: "q", placeholder: "Search a series or movie…", value: state.lastQuery, autocomplete: "off", "aria-label": "Search" });
    const btn = h("button", { class: "btn primary", type: "submit" }, icon("search", 16), "Search");
    const form = uiForm({ class: "searchbar", role: "search" }, async () => {
      const text = q.value.trim(); if (!text) return;
      state.lastQuery = text; state.lastReport = null; replace(msg); replace(report);
      replace(results, h("div", { class: "card" }, h("div", { class: "spinner", text: `Searching “${text}”…` })));
      try {
        const r = await api("api/search?q=" + encodeURIComponent(text));
        state.lastResults = r.results;
        if (r.results.length === 1) return openTitle(r.results[0], results, report, msg);
        renderResults(r.results, results, report, msg);
      } catch (e) { replace(results); replace(msg, errorBox(e)); }
    }, q, btn);
    const demo = TEST_PAGE && state.settings.demo
      ? h("div", { class: "alert note", role: "note" }, icon("sparkles", 16), h("span", { text: "Demo data: the titles and where they stream are made up. Try “lighthouse”, “circuit”, “atlas” or “kitchen”. Add a real TMDB key in Preferences for real data." }))
      : null;
    replace(page, pageHeader("Search", `Every season, home country first. Otherwise every country that streams it, and whether ${currentVpn() ? currentVpn().name : "a VPN"} can take you there.`),
      demo, form, msg, results, report);
    if (state.lastReport) renderReport(report);
    else if (state.lastResults) renderResults(state.lastResults, results, report, msg);
    else replace(results, empty("clapperboard", "Find a series or movie", `Type a title above. StreamScout checks ${countryName(state.settings.homeCountry)} first, season by season, then every other country.`));
    q.focus();
  }

  // First step after creating the account: connect TMDB (the data source).
  function viewConnect(page) {
    const msg = h("div");
    const keyIn = h("input", { type: "password", id: "cn-key", autocomplete: "off", spellcheck: "false" });
    const btn = h("button", { class: "btn primary", type: "submit" }, "Save and continue");
    replace(page, pageHeader("Connect TMDB", "StreamScout gets its streaming data from TMDB (powered by JustWatch)."),
      h("div", { class: "page narrow" }, uiForm({ class: "card" }, async () => {
        replace(msg);
        if (!keyIn.value.trim()) return replace(msg, errorBox(new Error("Paste your TMDB key first.")));
        busy(btn, true, "Checking key with TMDB…");
        try { await saveSettings({ tmdbKey: keyIn.value }); route(); }
        catch (e) { replace(msg, errorBox(e)); busy(btn, false, "Save and continue"); }
      },
      h("div", { class: "card-head" }, h("div", {}, h("h2", { class: "card-title" }, icon("key-round", 18), "Your TMDB key"),
        h("p", { class: "card-desc", text: "Paste your TMDB API Read Access Token or API key, from themoviedb.org → Settings → API. It is stored encrypted and never shown again." }))),
      field("cn-key", "TMDB token or API key", keyIn), msg,
      h("div", { class: "row end" },
        TEST_PAGE ? h("button", { class: "btn outline", type: "button", id: "cn-demo", onclick: async () => {
          try { state.settings = await api("api/demo", { method: "POST", body: {} }); state.lastReport = null; state.lastResults = null; route(); }
          catch (e) { replace(msg, errorBox(e)); }
        } }, icon("sparkles", 16), "Try demo data (no key)") : null,
        btn))));
    keyIn.focus();
  }

  function renderResults(list, results, report, msg) {
    if (!list.length) return replace(results, empty("search", "Nothing found", "Try another spelling, or the original title."));
    replace(results, h("div", { class: "card flush results" }, list.map((r) => h("button", { class: "result", type: "button", onclick: () => openTitle(r, results, report, msg) },
      r.poster ? h("img", { src: r.poster, alt: "", loading: "lazy" }) : h("div", { class: "ph" }),
      h("div", {},
        h("div", { class: "row" }, h("span", { class: "t", text: r.name }), r.year ? h("span", { class: "muted", text: r.year }) : null,
          h("span", { class: "badge secondary", text: r.type === "movie" ? "Movie" : "Series" })),
        h("div", { class: "o", text: r.overview })),
      icon("chevron-right", 16, "chev")))));
  }

  async function openTitle(r, results, report, msg) {
    replace(results); replace(msg); replace(report, h("div", { class: "card" }, h("div", { class: "spinner", text: "Checking every country…" })));
    try { state.lastReport = await api(`api/title/${r.type}/${encodeURIComponent(r.id)}`); renderReport(report); }
    catch (e) { replace(report); replace(msg, errorBox(e)); }
  }

  function platformCell(providers) {
    const icons = providers.map((p) => {
      const label = p.name + (p.type !== "flatrate" ? ` (${p.type})` : "") + (p.mine ? " · yours" : "");
      const text = () => h("span", { class: "badge outline" + (p.mine ? " mine" : ""), title: label, text: p.name });
      const inner = p.logo ? h("img", { src: p.logo, alt: p.name, title: label, class: p.mine ? "mine" : null, loading: "lazy" }) : text();
      if (p.logo) inner.addEventListener("error", () => inner.replaceWith(text()), { once: true });
      return p.link ? h("a", { href: p.link, target: "_blank", rel: "noopener noreferrer" }, inner) : inner;
    });
    return h("div", { class: "plat" }, icons);
  }
  const countryCell = (cc, long) => [h("span", { class: "flag", text: flag(cc) }), h("span", { class: "cn", text: long ? countryName(cc) : cc }), h("span", { class: "cc", text: cc })];

  function renderReport(report) {
    const r = state.lastReport;
    const vpn = currentVpn();
    // Dropdown choices come from this title's own data, so every option gives at least one row;
    // a filter left over from another title is reset before the rows are built.
    const elsewhere = r.seasons.filter((s) => s.status === "elsewhere").flatMap((s) => s.elsewhere);
    const seenCc = [...new Set(elsewhere.map((x) => x.country))];
    const seenSvc = [...new Set(elsewhere.flatMap((x) => x.providers.map((p) => p.name)))].sort((a, b) => a.localeCompare(b));
    if (/^[A-Z]{2}$/.test(state.filter.countries) && !seenCc.includes(state.filter.countries)) state.filter.countries = "vpn";
    if (!["all", "mine"].includes(state.filter.services) && !seenSvc.includes(state.filter.services)) state.filter.services = "all";
    const rows = [];
    for (const s of r.seasons) {
      const label = s.season === null ? "Movie" : s.season === 0 ? "Specials" : "Season " + s.season;
      const first = rows.length;
      const plain = (text) => rows.push(h("tr", {}, h("td", { class: "season", text: label }), h("td", { colspan: "3", class: "muted", text })));
      if (s.status === "home") {
        rows.push(h("tr", { class: "home" }, h("td", { class: "season", text: label }),
          h("td", {}, platformCell(s.home.providers)),
          h("td", {}, countryCell(s.home.country, true)), h("td", {}, h("span", { class: "badge secondary", text: "Home · no VPN needed" }))));
      } else if (s.status === "elsewhere") {
        const f = state.filter;
        // Recomputed here so switching VPN in the dropdown updates the table at once.
        let list = s.elsewhere.map((x) => ({ ...x, vpn: Boolean(vpn && vpn.covers(x.country)) }))
          .sort((a, b) => b.mine - a.mine || b.vpn - a.vpn || a.country.localeCompare(b.country));
        if (f.countries === "vpn" && vpn) list = list.filter((x) => x.vpn);
        else if (/^[A-Z]{2}$/.test(f.countries)) list = list.filter((x) => x.country === f.countries);
        if (f.services !== "all") {
          const keep = (p) => (f.services === "mine" ? p.mine : p.name === f.services);
          list = list.map((x) => ({ ...x, providers: x.providers.filter(keep) })).filter((x) => x.providers.length);
        }
        if (!list.length) plain(`Not in ${countryName(r.homeCountry)}. ${s.elsewhere.length} other countr${s.elsewhere.length === 1 ? "y" : "ies"}, none matching your filters.`);
        for (const x of list) {
          rows.push(h("tr", {}, h("td", { class: "season", text: label }),
            h("td", {}, platformCell(x.providers)),
            h("td", {}, countryCell(x.country, true)),
            h("td", {}, !vpn ? h("span", { class: "muted", text: "–" })
              : x.vpn ? h("span", { class: "badge solid" }, icon("check", 12), x.mine ? "Covered · yours" : "Covered")
              : h("span", { class: "badge outline" }, icon("x", 12), "Not covered"))));
        }
      } else if (s.status === "unaired") plain(s.season === null ? "Not released yet" : `Not aired yet${s.airDate ? ` (${dateLabel(s.airDate)})` : ""}`);
      else plain("Not on any subscription service right now");
      if (rows[first] && first > 0) rows[first].classList.add("seasonstart");
    }
    const q = encodeURIComponent(r.name);
    const slug = r.name.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    const links = [
      ["uNoGS", "https://unogs.com/"],
      ["JustWatch", `https://www.justwatch.com/${r.homeCountry.toLowerCase()}/search?q=${q}`],
      ["FlixPatrol", `https://flixpatrol.com/title/${slug}/streaming/`],
      ["Movie of the Night", "https://www.movieofthenight.com/"],
      ["WhereToWatch", "https://www.wheretowatch.stream/search"],
      ["CineMap", "https://cinemap.app/"],
    ];
    const vpnDd = dropdown({ id: "f-vpn", options: vpnOptions(), selected: [state.settings.vpnProvider], searchPlaceholder: "Find a VPN…",
      onChange: async ([id]) => {
        if (!id || id === state.settings.vpnProvider) return;
        try { await saveSettings({ vpnProvider: id }); renderReport(report); notify(`VPN set to ${(currentVpn() || { name: "none" }).name}`); }
        catch (e) { notify(e.message, true); }
      } });
    const ccDd = dropdown({ id: "f-country", selected: [state.filter.countries], searchPlaceholder: "Find a country…",
      options: [
        { value: "vpn", label: vpn ? `Countries ${vpn.name} covers` : "Countries my VPN covers", icon: "🛡️" },
        { value: "all", label: "All countries", icon: "🌍" },
        ...countryOptions(seenCc),
      ],
      onChange: ([v]) => { state.filter.countries = v; renderReport(report); } });
    const svcDd = dropdown({ id: "f-service", selected: [state.filter.services], searchPlaceholder: "Find a service…",
      options: [{ value: "all", label: "All services" }, { value: "mine", label: "Only my subscriptions" }, ...seenSvc.map((n) => ({ value: n, label: n }))],
      onChange: ([v]) => { state.filter.services = v; renderReport(report); } });
    replace(report,
      h("section", { class: "card" },
        h("div", { class: "showhead" }, r.poster ? h("img", { src: r.poster, alt: "" }) : null,
          h("div", {}, h("h2", {}, r.name, " ", h("span", { class: "muted", text: r.year })),
            h("div", { class: "row" },
              h("span", { class: "badge secondary", text: r.type === "movie" ? "Movie" : "Series" }),
              r.status ? h("span", { class: "muted", text: r.status }) : null,
              r.nextEpisode ? h("span", { class: "muted", text: `· Next: season ${r.nextEpisode.season}, ${dateLabel(r.nextEpisode.date)}` }) : null))),
        h("div", { class: "links" }, links.map(([n, u]) => h("a", { href: u, target: "_blank", rel: "noopener noreferrer" }, n, icon("external-link", 12))))),
      r.warning ? h("div", { class: "alert note", role: "status" }, h("span", { text: r.warning })) : null,
      h("section", { class: "card flush" },
        h("div", { class: "card-head" }, h("div", {},
          h("h2", { class: "card-title", text: "Where to watch" }),
          h("p", { class: "card-desc", text: `Home country: ${flag(r.homeCountry)} ${countryName(r.homeCountry)}. Your subscriptions are outlined and listed first.` }))),
        h("div", { class: "grid three", style: "padding:0 20px 16px" },
          field("f-vpn", "VPN", vpnDd.el), field("f-country", "Country", ccDd.el), field("f-service", "Streaming service", svcDd.el)),
        h("div", { class: "tablewrap" }, h("table", {},
          h("thead", {}, h("tr", {}, [r.type === "movie" ? "Type" : "Season", "Platform", "Country", vpn ? vpn.name : "VPN"].map((t) => h("th", { text: t })))),
          h("tbody", {}, rows)))));
  }

  // ---------- Preferences ----------
  function viewPrefs(page) {
    const s = state.settings;
    const msg = h("div");
    const tmdb = h("input", { type: "password", id: "st-tmdb", autocomplete: "off", placeholder: s.hasTmdbKey ? "Saved. Leave empty to keep it." : "Required" });
    const clearTmdb = h("input", { type: "checkbox", id: "st-clear-tmdb" });
    const home = dropdown({ id: "st-home", options: countryOptions(), selected: [s.homeCountry], searchPlaceholder: "Find a country…" });
    const customWrap = h("div", { class: "grid" });
    const custom = dropdown({ id: "st-vpn-custom", multiple: true, options: countryOptions(), selected: s.customVpnCountries,
      placeholder: "Pick the countries your VPN has servers in", searchPlaceholder: "Find a country…",
      summary: (v) => (v.length ? `${v.length} countr${v.length === 1 ? "y" : "ies"}: ${v.slice(0, 6).join(" ")}${v.length > 6 ? " …" : ""}` : "Pick the countries your VPN has servers in") });
    const vpnInfo = h("div", { class: "hint" });
    const paintVpn = (id) => {
      customWrap.hidden = id !== "custom";
      const v = state.vpns.vpns.find((x) => x.id === id);
      vpnInfo.textContent = id === "none" ? "The VPN column and filter are turned off."
        : id === "custom" ? "Tick every country your VPN offers."
        : v.all ? `${v.name} offers (virtual) locations in nearly every country.`
        : `${v.countries.length} countries. Lists change often; pick "Custom list" if yours differs. Updated ${state.vpns.updated}.`;
    };
    const vpnDd = dropdown({ id: "st-vpn", options: vpnOptions(), selected: [s.vpnProvider], searchPlaceholder: "Find a VPN…", onChange: ([id]) => paintVpn(id) });
    replace(customWrap, field("st-vpn-custom", "Countries in my VPN", custom.el),
      field("st-vpn-copy", "Start from a provider's list (replaces the ticks above)", dropdown({ id: "st-vpn-copy", placeholder: "Copy a provider's list…", searchPlaceholder: "Find a VPN…",
        options: state.vpns.vpns.filter((v) => !v.all).map((v) => ({ value: v.id, label: v.name, hint: `${v.countries.length} countries` })),
        onChange: ([id]) => { const v = state.vpns.vpns.find((x) => x.id === id); if (v) custom.set(v.countries); } }).el));
    paintVpn(s.vpnProvider);
    const picker = servicePicker(s.myServices);
    const channels = h("input", { type: "checkbox", id: "st-channels", checked: s.hideChannels });
    const specials = h("input", { type: "checkbox", id: "st-specials", checked: s.includeSpecials });
    const btn = h("button", { class: "btn primary", type: "submit" }, "Save preferences");
    const vpnField = h("div", { class: "field" }, h("label", { class: "lbl", for: "st-vpn", text: "My VPN" }), vpnDd.el, vpnInfo);
    replace(page, h("div", { class: "page narrow" },
      pageHeader("Preferences", "Where you are, which VPN you use and what you pay for."),
      uiForm({ class: "page" }, async () => {
        busy(btn, true, "Saving…"); replace(msg);
        const payload = {
          homeCountry: home.value(), myServices: picker.selected(), vpnProvider: vpnDd.value(), customVpnCountries: custom.values(),
          hideChannels: channels.checked, includeSpecials: specials.checked,
        };
        if (tmdb.value.trim()) payload.tmdbKey = tmdb.value.trim();
        if (clearTmdb.checked) payload.clear = ["tmdbKey"];
        try {
          await saveSettings(payload);
          state.lastReport = null; state.lastResults = null;
          notify("Preferences saved");
          viewPrefs(page);
        } catch (e) { replace(msg, errorBox(e)); busy(btn, false, "Save preferences"); }
      },
      section("Where you are", "Your home country is checked first; everything else is a VPN hop away.",
        h("div", { class: "grid two" }, field("st-home", "Home country", home.el), vpnField), customWrap),
      section("My subscriptions", "They're outlined in the results and listed first, so you can see when a VPN hop is all you need.",
        field("st-services", "Streaming services", picker.el)),
      section("TMDB", "Where the streaming data comes from (powered by JustWatch).",
        field("st-tmdb", `TMDB read access token or API key ${s.hasTmdbKey ? "(saved)" : "(required)"}`, tmdb, "From themoviedb.org → Settings → API. Stored encrypted; it is never shown again."),
        s.hasTmdbKey ? h("label", { class: "check", for: "st-clear-tmdb" }, clearTmdb, "Remove the saved TMDB key") : null),
      section("Results", null,
        h("label", { class: "check", for: "st-channels" }, channels, "Hide add-on channels (Amazon and Apple TV channels)"),
        h("label", { class: "check", for: "st-specials" }, specials, "Include \"Specials\" (season 0)")),
      msg, h("div", { class: "row end" }, btn)),
      section("Appearance", "Follow your device, or pick one. Remembered on this device.",
        segmented(themeChoice(), [["light", "Light"], ["dark", "Dark"], ["system", "System"]], setTheme, "Appearance")),
      section("About", null,
        h("div", { class: "about" }, h("span", { text: APP.name }), h("span", { class: "muted", text: `v${LATEST.version}` })),
        h("hr", { class: "sep" }),
        h("div", {}, h("button", { class: "btn outline", type: "button", onclick: () => go("whatsnew") }, icon("sparkles", 16), "What's new")))));
  }

  // Multi-select dropdown of every streaming service TMDB knows; ticked ones stay on top.
  function servicePicker(initial) {
    const note = h("span", { class: "muted" });
    const showChannels = h("input", { type: "checkbox", id: "st-showch" });
    let all = [];
    const toOptions = () => {
      const chosen = new Set(dd.values());
      const known = new Set(all.map((p) => p.name));
      const extra = [...chosen].filter((n) => !known.has(n)).map((n) => ({ name: n, logo: null, channel: false, regions: 0 }));
      return [...all, ...extra]
        .filter((p) => chosen.has(p.name) || showChannels.checked || !p.channel)
        .map((p) => ({ value: p.name, label: p.name, img: p.logo, hint: p.regions ? `${p.regions} countr${p.regions === 1 ? "y" : "ies"}` : "" }));
    };
    const dd = dropdown({ id: "st-services", multiple: true, selected: initial, placeholder: "No subscriptions picked", searchPlaceholder: "Find a service…",
      options: initial.map((n) => ({ value: n, label: n })),
      summary: (v) => (v.length ? `${v.length} selected: ${v.slice(0, 3).join(", ")}${v.length > 3 ? " …" : ""}` : "No subscriptions picked") });
    showChannels.addEventListener("change", () => dd.setOptions(toOptions()));
    note.textContent = "Loading the service list…";
    api("api/providers").then((r) => { all = r.providers; dd.setOptions(toOptions()); note.textContent = `${all.length} services known to TMDB.`; })
      .catch((e) => { note.textContent = `Couldn't load the service list (${e.message}). Your current selection is kept.`; });
    return {
      el: h("div", { class: "field" }, dd.el, h("div", { class: "row between" }, h("label", { class: "check", for: "st-showch" }, showChannels, "Show add-on channels"), note)),
      selected: () => dd.values(),
    };
  }

  // ---------- Security ----------
  async function viewSecurity(page) {
    replace(page, pageHeader("Security", "Your password, recovery codes, signed-in devices and the security log."), h("div", { class: "card" }, h("div", { class: "spinner", text: "Loading…" })));
    let sessions, events, me;
    try { [sessions, events, me] = await Promise.all([api("api/sessions"), api("api/security/events?limit=20"), api("api/me")]); }
    catch (e) { return replace(page, pageHeader("Security"), errorBox(e)); }
    const msg = h("div");
    const act = (label, cls, fn, iconName) => h("button", { class: `btn ${cls || "outline"}`, type: "button", onclick: async (ev) => {
      const b = ev.currentTarget; b.disabled = true; replace(msg);
      try { await fn(); } catch (e) { if (e.code !== "cancelled") replace(msg, errorBox(e)); }
      if (b.isConnected) b.disabled = false;
    } }, iconName ? icon(iconName, 16) : null, label);

    const newPw = h("input", { type: "password", id: "sec-newpw", autocomplete: "new-password" });
    const newPw2 = h("input", { type: "password", id: "sec-newpw2", autocomplete: "new-password" });

    const sessionList = h("ul", { class: "list" }, sessions.sessions.map((s) => h("li", {},
      h("div", {}, h("div", {}, s.device || "Unknown device", s.current ? h("span", { class: "badge secondary", style: "margin-left:8px", text: "This device" }) : null),
        h("div", { class: "muted", text: `${s.ip || "?"} · last active ${fmtDate(s.lastSeenAt)}` })),
      act(s.current ? "Sign out" : "Revoke", "ghost sm", async () => { await api(`api/sessions/${s.id}`, { method: "DELETE" }); if (s.current) boot(); else viewSecurity(page); }))));

    let pageNo = 0;
    const evList = h("ul", { class: "list" });
    const more = h("button", { class: "btn outline", type: "button" }, "Older events");
    const renderEvents = (list, append) => {
      const items = list.map((e) => h("li", {}, h("div", {}, h("div", { text: e.event.replace(/_/g, " ") }), h("div", { class: "muted", text: `${fmtDate(e.ts)} · ${e.ip || "–"}` }))));
      if (append) items.forEach((i) => evList.appendChild(i)); else replace(evList, items);
    };
    renderEvents(events.events, false);
    more.hidden = !events.hasMore;
    more.addEventListener("click", async () => {
      pageNo++;
      try { const r = await api(`api/security/events?limit=20&page=${pageNo}`); renderEvents(r.events, true); more.hidden = !r.hasMore; }
      catch (e) { replace(msg, errorBox(e)); }
    });

    replace(page, h("div", { class: "page narrow" },
      pageHeader("Security", "Your password, recovery codes, signed-in devices and the security log."), msg,
      section("Password", "Changing it signs out every other device.",
        h("div", { class: "grid two" }, field("sec-newpw", "New password", newPw), field("sec-newpw2", "New password again", newPw2)),
        h("div", { class: "row end" }, act("Change password", "primary", async () => {
          if (newPw.value !== newPw2.value) throw new Error("The two passwords don't match.");
          await withReauth(() => api("api/auth/password", { method: "POST", body: { newPassword: newPw.value } }));
          newPw.value = newPw2.value = "";
          notify("Password changed. Other devices were signed out.");
        }))),
      section("Recovery codes", `${me.codesLeft} of 10 unused. Making new codes replaces all old ones.`,
        h("div", {}, act("Make new recovery codes", "outline", async () => {
          const r = await withReauth(() => api("api/auth/recovery-codes", { method: "POST", body: {} }));
          viewCodes(r.recoveryCodes, false);
        }))),
      section("Signed-in devices", null, sessionList,
        h("div", {}, act("Sign out other devices", "outline", async () => {
          const r = await api("api/sessions/revoke-others", { method: "POST", body: {} });
          await viewSecurity(page); notify(`Signed out ${r.signedOut} other device(s).`);
        }))),
      section("Recent security events", null, evList, h("div", {}, more)),
      section("Delete all data", "Removes your settings, the saved TMDB key and the image cache. Your account and the security log stay.",
        h("div", {}, confirmButton("Delete all data", async () => {
          try {
            await withReauth(() => api("api/data/delete-all", { method: "POST", body: {} }));
            state.settings = await api("api/settings"); state.lastReport = null; state.lastResults = null;
            notify("All data deleted.");
          } catch (e) { if (e.code !== "cancelled") notify(e.message, true); }
        })))));
  }

  // ---------- What's new: the short way (pop-up) ----------
  function whatsNewDialog() {
    markSeen();
    const close = () => { dlg.close(); dlg.remove(); };
    const dlg = h("dialog", { class: "whats-new-dialog", "aria-labelledby": "wn-title" }, h("div", { class: "dlg" },
      h("div", {},
        h("h3", { id: "wn-title" }, icon("sparkles", 20), "What's new"),
        h("div", { class: "sub" }, h("span", { class: "badge secondary", text: "Latest" }), `${dateLabel(LATEST.date)} · v${LATEST.version}`)),
      h("div", { class: "page", style: "gap:12px" },
        h("div", { style: "font-size:18px;font-weight:500;line-height:1.35", text: LATEST.title }),
        h("p", { class: "muted", style: "margin:0", text: LATEST.summary }),
        h("ul", { class: "bullets" }, LATEST.items.slice(0, 3).map((t) => h("li", { text: t })))),
      RELEASES.length > 1 ? h("div", { class: "wn-earlier" }, h("div", { class: "h", text: "Earlier" }),
        h("ul", {}, RELEASES.slice(1, 4).map((r) => h("li", {}, h("span", { class: "d", text: dateLabel(r.date).replace(/ \d{4}$/, "") }), h("span", { class: "t", text: r.title }), h("span", { class: "v", text: `v${r.version}` }))))) : null,
      h("div", { class: "row end" },
        h("button", { class: "btn ghost", type: "button", onclick: close }, "Close"),
        h("button", { class: "btn primary", type: "button", onclick: () => { close(); go("whatsnew"); } }, "See all updates", icon("arrow-right", 16)))));
    dlg.addEventListener("cancel", () => dlg.remove());
    document.body.appendChild(dlg);
    dlg.showModal();
  }

  // ---------- What's new: the long way (screen) ----------
  function viewWhatsNew(page) {
    markSeen();
    const earlier = RELEASES.slice(1);
    const months = [...new Set(earlier.map((r) => monthOf(r.date)))];
    const collapsible = (el, btn, body, open) => {
      const set = (o) => { el.dataset.open = String(o); body.hidden = !o; btn.setAttribute("aria-expanded", String(o)); };
      btn.addEventListener("click", () => set(el.dataset.open !== "true")); set(open);
    };
    replace(page, h("div", { class: "page", style: "max-width:56rem;margin:0 auto;width:100%" },
      h("div", { class: "wn-head" },
        h("div", { class: "wn-bars", "aria-hidden": "true" }, [40, 62, 84].map((ht, i) => h("span", { style: `height:${ht}%;opacity:${0.5 + i * 0.25}` }))),
        h("div", { style: "position:relative" }, h("div", { class: "eyebrow", text: APP.name }), h("h1", { text: "What's new" }), h("p", { text: "Every release, newest first." }))),
      h("section", { class: "card wn-latest" },
        h("div", { class: "wn-meta" }, h("span", { class: "badge secondary", text: "Latest" }), h("span", { text: dateLabel(LATEST.date) }), h("span", { text: `v${LATEST.version}` })),
        h("h2", { text: LATEST.title }),
        h("ul", { class: "bullets" }, LATEST.items.map((t) => h("li", { text: t })))),
      months.map((m, mi) => {
        const list = earlier.filter((r) => monthOf(r.date) === m);
        const body = h("ol", { class: "wn-list" }, list.map((r, i) => {
          const rb = h("div", { class: "wn-body" }, h("p", { text: r.summary }), h("ul", { class: "bullets circle" }, r.items.map((t) => h("li", { text: t }))));
          const btn = h("button", { type: "button" }, h("span", { class: "d", text: dateLabel(r.date).replace(/ \d{4}$/, "") }), h("span", { class: "t", text: r.title }), h("span", { class: "v", text: `v${r.version}` }), icon("chevron-right", 16));
          const li = h("li", { class: "wn-rel" }, btn, rb);
          collapsible(li, btn, rb, mi === 0 && i === 0);
          return li;
        }));
        const btn = h("button", { type: "button" }, icon("chevron-down", 20), h("span", { class: "m", text: m }), h("span", { class: "n", text: `${list.length} update${list.length === 1 ? "" : "s"}` }));
        const wrap = h("div", { class: "wn-month" }, btn, body);
        collapsible(wrap, btn, body, mi === 0);
        return wrap;
      })));
  }

  applyTheme();
  boot();
})();
