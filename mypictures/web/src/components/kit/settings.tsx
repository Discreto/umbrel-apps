/** Shared UI kit (same in every umbrel-apps app; MyFinances is the source, see scripts/sync-ui-kit.mjs).
 *  The Settings page: one layout and one order of sections in every app. An app passes the sections it has;
 *  the ones it lacks are skipped, so the order is the same everywhere:
 *    1. the app's own settings (what the app does: tracking, AI, job feed, categories, …, in the app's order)
 *    2. Notifications   3. APIs   4. People   5. Pocket ID   6. Public address   7. Security   8. Your data
 *  The app's own settings come first because they are what people open Settings for; the account and server
 *  sections follow, and Your data (with "Delete all data") is always last. */
import { Fragment, type ReactNode } from "react";
import { PageHeader } from "@/components/kit/blocks";

export const SETTINGS_ORDER = ["app", "notifications", "apis", "people", "pocketId", "publicAddress", "security", "data"] as const;
export type SettingsSlot = (typeof SETTINGS_ORDER)[number];

export function SettingsPage({ footer, ...sections }: Partial<Record<SettingsSlot, ReactNode>> & {
  /** below the sections, e.g. a data source's required credit */
  footer?: ReactNode;
}) {
  return <>
    <PageHeader title="Settings" />
    <div className="settings-sections flex flex-col gap-4">
      {SETTINGS_ORDER.map((k) => sections[k] ? <Fragment key={k}>{sections[k]}</Fragment> : null)}
    </div>
    {footer}
  </>;
}
