import type { BaseSQLiteDatabase } from "drizzle-orm/sqlite-core";
import type * as schema from "./schema";

/** A synchronous SQLite database: better-sqlite3 on the Umbrel, sql.js in the browser preview. */
export type DB = BaseSQLiteDatabase<"sync", any, typeof schema>;
