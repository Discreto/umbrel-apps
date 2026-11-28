/** Default categories, rules and settings for a fresh database. */
import { DEFAULT_CATEGORIES, DEFAULT_RULES } from "@finances/shared";
import { eq } from "drizzle-orm";
import { categories, rules, settings } from "./schema";
import type { DB } from "./types";

export const DEFAULT_SETTINGS: Record<string, string> = { home_country: "NL", currency: "EUR", property_value_cents: "", household_name: "Us" };

export function seed(db: DB) {
  db.transaction((tx) => {
    for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) tx.insert(settings).values({ key, value }).onConflictDoNothing().run();
    if (tx.select().from(categories).all().length) return;
    for (const [name, color, kind, fixed, icon] of DEFAULT_CATEGORIES) tx.insert(categories).values({ name, color, kind, fixed: !!fixed, icon }).run();
    const ids = new Map(tx.select().from(categories).all().map((c) => [c.name, c.id]));
    for (const [name, , , , , parent] of DEFAULT_CATEGORIES) if (parent) tx.update(categories).set({ parentId: ids.get(parent)! }).where(eq(categories.id, ids.get(name)!)).run();
    for (const [cat, pattern, direction, noCard] of DEFAULT_RULES)
      tx.insert(rules).values({ pattern, categoryId: ids.get(cat)!, direction, priority: 0, builtin: true, noCard: !!noCard }).run();
  });
}
