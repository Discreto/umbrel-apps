/**
 * Each person's finances in a database of their own (Node only; the browser preview has one person).
 * The first account keeps the app's original database; everyone else gets people/<data key>.db, opened,
 * migrated and seeded on first use. During a request, the signed-in person's database is the "current"
 * one (AsyncLocalStorage), so every query of the API reaches only their data: there is no other user's
 * row to leak, whatever a query does (A01-2).
 */
import { AsyncLocalStorage } from "node:async_hooks";
import type { DB } from "./db/types";

export interface PeopleData {
  /** Runs fn (and everything it awaits) with db as the current database. */
  run<T>(db: DB, fn: () => T): T;
  /** The current request's database, if one was chosen. */
  current(): DB | undefined;
  /** A person's own database, by their data key. */
  open(key: string): DB;
  /** Closes and deletes a person's own database. */
  remove(key: string): void;
}

export const DATA_KEY = /^[0-9a-f]{32}$/;

export function peopleData(store: { open(key: string): DB; remove(key: string): void }): PeopleData {
  const als = new AsyncLocalStorage<DB>();
  const opened = new Map<string, DB>();
  const check = (key: string) => { if (!DATA_KEY.test(key)) throw new Error("bad data key"); return key; };
  return {
    run: (db, fn) => als.run(db, fn),
    current: () => als.getStore(),
    open(key) {
      let db = opened.get(check(key));
      if (!db) { db = store.open(key); opened.set(key, db); }
      return db;
    },
    remove(key) { opened.delete(check(key)); store.remove(key); },
  };
}
