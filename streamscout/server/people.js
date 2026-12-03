"use strict";
// Who a request is for. Each person's preferences and lists are their own: settings.js and recs.js read the
// signed-in person from here, so a handler can't forget to scope a query [A01-2]. Outside a signed-in
// request there is no one: personal data is then out of reach (fail closed, A10-1).

const { AsyncLocalStorage } = require("node:async_hooks");

const als = new AsyncLocalStorage();

/** Runs fn for this person. */
const runAs = (userId, fn) => als.run({ userId }, fn);
/** The signed-in person's id, or null outside a signed-in request. */
const currentUser = () => als.getStore()?.userId ?? null;
/** The signed-in person's id; throws when there is none. */
function requireUser() {
  const id = currentUser();
  if (!Number.isInteger(id) || id < 1) throw Object.assign(new Error("No signed-in person for personal data."), { code: "no_user" });
  return id;
}

module.exports = { runAs, currentUser, requireUser };
