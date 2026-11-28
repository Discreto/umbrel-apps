# @myfinances/dutch-tax-module

Dutch Tax Helper as a module for another app. Built for **My Finances**, and usable in any app with the same stack (React 19, Tailwind 4, shadcn/radix UI, Hono).

It estimates the whole Dutch income tax return (box 1, 2 and 3) for 2021–2026 and compares it with your assessment: paid too much, accurate (within €10) or paid too little. It also has step-by-step guides with Belastingdienst links, and stores your documents. Every rate is taken from belastingdienst.nl and linked in the screens. An estimate, not tax advice.

| Part | Import | What it is |
|---|---|---|
| Screens | `@myfinances/dutch-tax-module` | `<TaxModule />`: Overview, Return, Documents, Guide and Settings, with their own tab bar |
| API | `@myfinances/dutch-tax-module/server` | `createTaxRouter({ storage })`: a Hono router you mount, e.g. at `/api/tax` |
| Styles | `@myfinances/dutch-tax-module/styles.css` | Two extra CSS rules (everything else comes from the host's theme) |

The module doesn't bring its own theme, privacy button, toasts, What's new or URL handling. It uses the host's:
- **Dark mode:** `.dark` on `<html>`
- **Privacy mode:** `html.privacy-mode` blurs `.privacy-sensitive`
- **Toasts:** the host's Sonner `<Toaster />`
- **Design tokens:** My Finances' CSS variables, such as `--positive`, `--negative`, `shadow-border-xs` and `.segmented`

## Install

```bash
npm install ./vendor/myfinances-dutch-tax-module-1.0.0.tgz   # in the host's web and server workspaces
```
Peer dependencies (already in My Finances): `react`, `react-dom`, `lucide-react`, `radix-ui`, `sonner`, `clsx`, `tailwind-merge`, `class-variance-authority`, and `hono` on the server.

## 1. Server: mount the API with your storage

You decide where the data lives. Supply five functions:

```ts
import { createTaxRouter, type HostStorage } from "@myfinances/dutch-tax-module/server";

const storage: HostStorage = {
  get: (key) => …,            // JSON text saved under "state", "settings" or "files", or null
  set: (key, value) => …,
  getBlob: (id) => …,         // uploaded documents as Uint8Array
  putBlob: (id, bytes) => …,
  deleteBlob: (id) => …,
};
api.route("/tax", createTaxRouter({ storage }));   // with api = new Hono().basePath("/api")
```

For a SQLite host, `STORAGE_SQL` has the two tables (`tax_kv`, `tax_blobs`) to add as a migration. `memoryStorage()` is an in-memory version for tests and browser previews.

Options:
- `canExtract`: set it to `false` where documents must never be sent to the Anthropic API (e.g. a browser preview).
- `fetchImpl` and `newId`: replace these in tests.

## 2. Web: show the screens

```tsx
import { TaxModule } from "@myfinances/dutch-tax-module";

<TaxModule apiBase="/api/tax" />
```
Props:
- `apiBase`: where you mounted the API (default `/api/tax`)
- `initialView`: `overview | return | documents | guide | settings`
- `onViewChange(view)`: called when the user switches screens
- `showTabs`: default `true`
- `className`

## 3. Styles: let Tailwind see the module

In the host's Tailwind entry CSS, after `@import "tailwindcss";`:
```css
@source "../../../node_modules/@myfinances/dutch-tax-module/dist";  /* path from that CSS file to node_modules */
@import "@myfinances/dutch-tax-module/styles.css";
```

## The API

All routes are relative to where you mount the router. Errors come back as `{ detail }`.
- `GET /state` (figures, public settings, document list); `PUT /state`
- `PUT /settings` (API key and model); `POST /settings/test`
- `POST /files` (raw body, `x-file-name` header); `GET`, `PATCH` and `DELETE /files/:id`; `POST /files/:id/extract`
- `GET /export` (everything except the API key)

## Privacy

- **Without an Anthropic API key:** nothing leaves the host.
- **With a key:** the user adds their own key under Taxes → Settings. Uploaded documents are then sent from the server to the Anthropic API to read the figures.
- **The key itself:** it is stored through your `storage`, never sent to the browser, and left out of `/export`.

## Building the package

The module is built from the Dutch Tax Helper source in `dutch-tax/` (one source of truth for the standalone app and the module):
```bash
cd dutch-tax/module && npm run pack     # → dutch-tax/dist-module/myfinances-dutch-tax-module-<version>.tgz
```
Bump `version` in `module/package.json` for every release. Then copy the `.tgz` into the host's `vendor/` folder and update the file name in its `package.json`.
