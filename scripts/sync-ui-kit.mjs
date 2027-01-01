#!/usr/bin/env node
// Keeps the shared UI kit (and the Express apps' shared sign-in, below) identical in every app of the umbrel-apps store.
// MyFinances (app/web) is the source; CV Matcher, StreamScout and MyParcels get exact copies.
//   node scripts/sync-ui-kit.mjs          copy the kit from app/web into the other apps
//   node scripts/sync-ui-kit.mjs --check  fail (exit 1) when a copy differs or is missing (CI)
// Each app keeps its own src/app.config.ts (name, icon, storage prefix), src/lib/changelog.ts,
// src/assets/icon.svg, routes and screens. Everything listed in KIT is shared and must not be
// edited in the copies: change it in app/web and run this script.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const SOURCE = "app/web";
const TARGETS = ["cvmatcher/web", "streamscout/web", "myparcels/web", "mycollections/web", "mypictures/web", "myflights/web", "myvouchers/web", "mysongs/web", "mylingo/web", "mykeys/web"];
// Folders are copied whole (files that exist only in a copy are removed); files one by one.
const KIT = [
  "src/components/ui",
  "src/components/kit",
  "src/lib/utils.ts",
  "src/lib/i18n.tsx",
  "src/lib/theme.tsx",
  "src/lib/toast.tsx",
  "src/styles/theme.css",
  "src/assets/fonts",
];

const files = (p) => (statSync(p).isDirectory() ? readdirSync(p).flatMap((f) => files(join(p, f))) : [p]);
const check = process.argv.includes("--check");
const problems = [];

for (const target of TARGETS) {
  for (const item of KIT) {
    const src = join(root, SOURCE, item), dst = join(root, target, item);
    if (check) {
      const want = files(src).map((f) => relative(src, f));
      const have = existsSync(dst) ? files(dst).map((f) => relative(dst, f)) : [];
      for (const f of want) {
        const a = join(src, f), b = join(dst, f);
        if (!existsSync(b)) problems.push(`${target}/${item}${f ? "/" + f : ""} is missing`);
        else if (!readFileSync(a).equals(readFileSync(b))) problems.push(`${target}/${item}${f ? "/" + f : ""} differs from ${SOURCE}`);
      }
      for (const f of have) if (!want.includes(f)) problems.push(`${target}/${item}/${f} is not in ${SOURCE}`);
    } else {
      if (statSync(src).isDirectory()) rmSync(dst, { recursive: true, force: true });
      mkdirSync(dirname(dst), { recursive: true });
      cpSync(src, dst, { recursive: true });
    }
  }
  for (const own of ["src/app.config.ts", "src/lib/changelog.ts", "src/assets/icon.svg"])
    if (!existsSync(join(root, target, own))) problems.push(`${target}/${own} is missing (each app needs its own)`);
}

// The Dutch tax module (built into MyFinances as a package) shares single kit files: same look, same code.
// It has no i18n of its own: its src/lib/i18n.tsx is a shim, and MyFinances translates the page as a whole.
const MODULE = "dutch-tax/web";
for (const item of ["src/components/kit/ai-countdown.tsx"]) {
  const src = join(root, SOURCE, item), dst = join(root, MODULE, item);
  if (check) {
    if (!existsSync(dst)) problems.push(`${MODULE}/${item} is missing`);
    else if (!readFileSync(src).equals(readFileSync(dst))) problems.push(`${MODULE}/${item} differs from ${SOURCE}`);
  } else { mkdirSync(dirname(dst), { recursive: true }); cpSync(src, dst); }
}

// The shared sign-in of the Express apps (people, roles, account requests, owner reset): CV Matcher is the
// source. Each app keeps its own server/src/app-id.ts, security/log.ts event list, security/http.ts body limits,
// db.ts migrations and app.ts wiring.
// Its Portuguese texts are in the kit's dictionary (app/web/src/lib/i18n.tsx), so every app has them.
const SIGNIN_SOURCE = "cvmatcher";
const SIGNIN_TARGETS = ["myparcels", "myflights", "mycollections", "mypictures", "myvouchers", "mysongs", "mylingo", "mykeys"];
const SIGNIN = ["server/src/security/auth.ts", "server/src/security/sso.ts",
  // the security helpers around it; each app's own part (key label, extra refused passwords) is in server/src/app-id.ts
  "server/src/security/crypto.ts", "server/src/security/passwords.ts", "server/src/security/ratelimit.ts",
  "server/src/security/public-address.ts", "server/src/validation.ts", "web/src/components/public-address.tsx",
  "tests/public-address.test.ts", "tests/people.test.ts", "tests/sso.test.ts", "web/src/lib/auth.tsx", "web/src/components/people.tsx", "web/src/components/sso.tsx"];
for (const target of SIGNIN_TARGETS) {
  for (const item of SIGNIN) {
    const src = join(root, SIGNIN_SOURCE, item), dst = join(root, target, item);
    if (check) {
      if (!existsSync(dst)) problems.push(`${target}/${item} is missing`);
      else if (!readFileSync(src).equals(readFileSync(dst))) problems.push(`${target}/${item} differs from ${SIGNIN_SOURCE}`);
    } else { mkdirSync(dirname(dst), { recursive: true }); cpSync(src, dst); }
  }
}

// Phone notifications (ntfy) of CV Matcher and MyParcels: CV Matcher is the source. Each app keeps its own notes
// (what it sends), test route text and Section description. MyFlights and StreamScout store theirs differently.
for (const item of ["server/src/notify.ts", "web/src/components/notifications.tsx"]) {
  const src = join(root, "cvmatcher", item), dst = join(root, "myparcels", item);
  if (check) {
    if (!existsSync(dst)) problems.push(`myparcels/${item} is missing`);
    else if (!readFileSync(src).equals(readFileSync(dst))) problems.push(`myparcels/${item} differs from cvmatcher`);
  } else { mkdirSync(dirname(dst), { recursive: true }); cpSync(src, dst); }
}

// Copies saved on a device for use without internet: MyTrips is the source, MyVouchers has the same files. (MySongs has
// its own, older version for its setlists.) What is saved, and how it is shown, is each app's own.
for (const item of ["web/public/sw.js", "web/src/lib/saved.ts", "web/src/components/saved.tsx", "tests/offline-app.test.ts"]) {
  const src = join(root, "myflights", item), dst = join(root, "myvouchers", item);
  if (check) {
    if (!existsSync(dst)) problems.push(`myvouchers/${item} is missing`);
    else if (!readFileSync(src).equals(readFileSync(dst))) problems.push(`myvouchers/${item} differs from myflights`);
  } else { mkdirSync(dirname(dst), { recursive: true }); cpSync(src, dst); }
}

// How an app gets its keys from MyKeys: MyKeys is the source of both sides of the conversation. The Express apps have
// exact copies. MyFinances and StreamScout store things their own way, so their client imports ./host (their own file)
// instead; StreamScout has no build step for its server, so its copies are the same code without the types.
const same = (s) => s;
const hosted = (ext) => (s) => s.replace(/from "\.\.\/(?:db|security\/crypto|security\/log)\.js"/g, `from "./host${ext}"`);
const plain = (s) => stripTypeScriptTypes(hosted(".mjs")(s)).replace('from "./seal.js"', 'from "./seal.mjs"').replace(/[ \t]+$/gm, "").replace(/\n{3,}/g, "\n\n");
const KEY_CLIENTS = [...["mylingo", "mycollections", "cvmatcher", "mysongs", "myflights", "myparcels"].map((app) => [`${app}/server/src/mykeys`, ".ts", same]),
  ["app/server/src/mykeys", ".ts", hosted("")], ["streamscout/server/mykeys", ".mjs", plain]];
for (const [dir, ext, change] of KEY_CLIENTS) for (const name of ["seal", "client"]) {
  const dst = join(root, dir, name + ext), want = change(readFileSync(join(root, "mykeys/server/src/mykeys", `${name}.ts`), "utf8"));
  if (check) {
    if (!existsSync(dst)) problems.push(`${dir}/${name}${ext} is missing`);
    else if (readFileSync(dst, "utf8") !== want) problems.push(`${dir}/${name}${ext} differs from mykeys`);
  } else { mkdirSync(dirname(dst), { recursive: true }); writeFileSync(dst, want); }
}

// One Settings layout and order in every app: each app's Settings page is the kit's SettingsPage
// (src/components/kit/settings.tsx), never its own page header and list of sections.
for (const app of [SOURCE, ...TARGETS]) {
  const page = join(root, app, "src/views/Settings.tsx");
  const text = existsSync(page) ? readFileSync(page, "utf8") : "";
  if (!/<SettingsPage\b/.test(text) || /<PageHeader\b/.test(text)) problems.push(`${app}/src/views/Settings.tsx must render the kit's <SettingsPage> (one Settings order in every app)`);
}

if (problems.length) {
  console.error(`UI kit out of sync:\n  ${problems.join("\n  ")}\nRun: node scripts/sync-ui-kit.mjs`);
  process.exit(1);
}
console.log(check ? "UI kit: every app matches app/web." : `UI kit copied from ${SOURCE} to ${TARGETS.join(", ")}.`);
