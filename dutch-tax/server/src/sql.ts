/** Two small tables a SQLite host can add for the module (as a migration). */
export const STORAGE_SQL = `CREATE TABLE IF NOT EXISTS tax_kv (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS tax_blobs (id TEXT PRIMARY KEY NOT NULL, bytes BLOB NOT NULL);`;
