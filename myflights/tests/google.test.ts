import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { savePublicAddress } from "../server/src/security/public-address.js";
import { addPerson, Client, googleCalls, googleState, resetFakes, setUp, startApp, type TestApp } from "./helpers.js";

let app: TestApp;
beforeEach(async () => { resetFakes(); app = await startApp(); savePublicAddress(app.db, "https://flights.example.com", false); });
afterEach(async () => { await app.close(); });

const CLIENT = { clientId: "123456789-abcdefghij0123456789.apps.googleusercontent.com", clientSecret: "GOCSPX-abcdefghijklmnopqrstuv" };
const manual = { number: "TP 1351", date: "2030-07-10", from: "LIS", to: "AMS", departs: "06:10", arrives: "10:05", depOffset: 60, arrOffset: 120 };
const until = async (ok: () => boolean) => { for (let i = 0; i < 100 && !ok(); i++) await new Promise((r) => setTimeout(r, 20)); expect(ok()).toBe(true); };
const cookieOf = (r: { headers: Headers }) => r.headers.getSetCookie().find((c) => c.startsWith("mf_gstate="))!.split(";")[0]!;

/** Sign in with (fake) Google as this client; returns where the callback sends the browser. */
async function connect(client: Client, opts: { code?: string; cookie?: string | null; state?: string } = {}) {
  const start = await client.post("/api/calendar/google/connect");
  expect(start.status).toBe(200);
  const url = new URL(start.data.url);
  expect(url.origin + url.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
  expect(url.searchParams.get("redirect_uri")).toBe("https://flights.example.com/api/calendar/google/callback");
  expect(url.searchParams.get("code_challenge_method")).toBe("S256");
  const state = opts.state ?? url.searchParams.get("state")!;
  const browser = new Client(app.base, null); // Google's redirect: no session cookie (SameSite=Strict), no Origin
  const cookie = opts.cookie === undefined ? cookieOf(start) : opts.cookie;
  const r = await browser.req("GET", `/api/calendar/google/callback?state=${encodeURIComponent(state)}&code=${opts.code ?? "good-code"}`, cookie ? { headers: { cookie } } : {});
  return { r, state, cookie: cookieOf(start) };
}

describe("Google Calendar sync", () => {
  it("connects, writes flights to the primary calendar, follows changes and deletions, and never exposes the tokens", async () => {
    const { client } = await setUp(app);
    expect((await client.get("/api/calendar/google")).data).toMatchObject({ setUp: false, connected: false });
    expect((await client.put("/api/calendar/google/client", CLIENT)).status).toBe(200);
    const f = (await client.post("/api/flights/manual", manual)).data.flight;

    const { r } = await connect(client);
    expect(r.status).toBe(302);
    expect(r.headers.get("location")).toBe("/?google=connected#settings");
    const st = (await client.get("/api/calendar/google")).data;
    expect(st).toMatchObject({ connected: true, email: "me@example.com", calendarId: "me@example.com" });
    expect(JSON.stringify(st)).not.toMatch(/secret|refresh|ya29|GOCSPX/);
    // stored encrypted
    expect(JSON.stringify(app.db.prepare("SELECT * FROM google_accounts").all())).not.toContain("1//refresh-secret");
    expect(JSON.stringify(app.db.prepare("SELECT * FROM settings").all())).not.toContain(CLIENT.clientSecret);

    const key = `me@example.com/mf${f.id.replace(/-/g, "")}`;
    await until(() => googleState.events.has(key));
    const ev = googleState.events.get(key);
    expect(ev.summary).toContain("TP1351");
    expect(ev.start.dateTime).toBe("2030-07-10T05:10:00.000Z");
    expect(JSON.stringify(ev)).not.toContain("ABC123");

    // a change goes out at once
    await client.req("PATCH", `/api/flights/${f.id}`, { json: { bookingRef: "ABC123", seat: "12A", note: "x" } });
    app.db.prepare("UPDATE flights SET dep_gate = 'D5' WHERE id = ?").run(f.id);
    await client.req("PATCH", `/api/flights/${f.id}`, { json: { note: "y" } });
    await until(() => String(googleState.events.get(key)?.description).includes("D5"));
    expect(JSON.stringify(googleState.events.get(key))).not.toMatch(/ABC123|12A/);
    // nothing changed: no call
    const n = googleCalls.length;
    expect((await client.post("/api/calendar/google/sync")).status).toBe(200);
    expect(googleCalls.length).toBe(n);
    // deleted flight: its event goes
    await client.del(`/api/flights/${f.id}`);
    await until(() => !googleState.events.has(key));
  });

  it("moves the events to another calendar the person picks, but only one they can write to", async () => {
    const { client } = await setUp(app);
    await client.put("/api/calendar/google/client", CLIENT);
    const f = (await client.post("/api/flights/manual", manual)).data.flight;
    await connect(client);
    const id = `mf${f.id.replace(/-/g, "")}`;
    await until(() => googleState.events.has(`me@example.com/${id}`));
    expect((await client.get("/api/calendar/google/calendars")).data.calendars.map((c: any) => c.name)).toEqual(["Me", "Family"]);
    expect((await client.put("/api/calendar/google/calendar", { calendarId: "someone-else@example.com" })).status).toBe(400);
    expect((await client.put("/api/calendar/google/calendar", { calendarId: "family123@group.calendar.google.com" })).data.calendarName).toBe("Family");
    await until(() => googleState.events.has(`family123@group.calendar.google.com/${id}`) && !googleState.events.has(`me@example.com/${id}`));
  });

  it("refuses a callback without the browser's cookie, with a wrong or reused state, or a bad code", async () => {
    const { client } = await setUp(app);
    await client.put("/api/calendar/google/client", CLIENT);
    expect((await connect(client, { cookie: null })).r.headers.get("location")).toBe("/?google=failed#settings");
    expect((await connect(client, { state: "A".repeat(43), cookie: `mf_gstate=${"A".repeat(43)}` })).r.headers.get("location")).toBe("/?google=failed#settings");
    expect((await connect(client, { code: "bad" })).r.headers.get("location")).toBe("/?google=failed#settings");
    const ok = await connect(client);
    expect(ok.r.headers.get("location")).toBe("/?google=connected#settings");
    // the same state again (replay)
    const again = await new Client(app.base, null).req("GET", `/api/calendar/google/callback?state=${ok.state}&code=good-code`, { headers: { cookie: ok.cookie } });
    expect(again.headers.get("location")).toBe("/?google=failed#settings");
  });

  it("each person connects their own Google; only an admin sets up the Google client; everything needs a session", async () => {
    const { client } = await setUp(app);
    const anon = new Client(app.base);
    for (const [m, u] of [["GET", "/api/calendar/google"], ["POST", "/api/calendar/google/connect"], ["GET", "/api/calendar/google/calendars"], ["PUT", "/api/calendar/google/calendar"], ["POST", "/api/calendar/google/sync"], ["DELETE", "/api/calendar/google"], ["PUT", "/api/calendar/google/client"]] as const)
      expect((await anon.req(m, u, m === "GET" || m === "DELETE" ? {} : { json: {} })).status, `${m} ${u}`).toBe(401);
    const other = await addPerson(app, client);
    expect((await other.client.put("/api/calendar/google/client", CLIENT)).status).toBe(403);
    expect((await other.client.post("/api/calendar/google/connect")).status).toBe(409); // not set up yet
    await client.put("/api/calendar/google/client", CLIENT);
    expect((await other.client.get("/api/calendar/google")).data.clientId).toBeUndefined();
    await connect(client);
    expect((await other.client.get("/api/calendar/google")).data.connected).toBe(false);
    expect((await other.client.get("/api/calendar/google/calendars")).status).toBe(409);
  });

  it("needs the public address, and a recent password to set up the client", async () => {
    const { client } = await setUp(app);
    app.db.prepare("UPDATE sessions SET reauth_at = ?").run(Date.now() - 6 * 60 * 1000);
    expect((await client.put("/api/calendar/google/client", CLIENT)).data.error).toBe("reauth");
    app.db.prepare("UPDATE sessions SET reauth_at = ?").run(Date.now());
    expect((await client.put("/api/calendar/google/client", { clientId: "nope", clientSecret: CLIENT.clientSecret })).status).toBe(400);
    await client.put("/api/calendar/google/client", CLIENT);
    savePublicAddress(app.db, "", false);
    expect((await client.post("/api/calendar/google/connect")).data.error).toBe("public_address_missing");
  });

  it("shows when Google's sign-in has expired, and disconnecting removes the events and revokes the token", async () => {
    const { client } = await setUp(app);
    await client.put("/api/calendar/google/client", CLIENT);
    const f = (await client.post("/api/flights/manual", manual)).data.flight;
    await connect(client);
    const key = `me@example.com/mf${f.id.replace(/-/g, "")}`;
    await until(() => googleState.events.has(key));
    expect((await client.del("/api/calendar/google")).data.connected).toBe(false);
    expect(googleState.events.has(key)).toBe(false);
    expect(googleCalls.some((c) => c.url === "https://oauth2.googleapis.com/revoke")).toBe(true);
    expect(app.db.prepare("SELECT COUNT(*) AS n FROM google_events").get()).toEqual({ n: 0 });

    // connect again, then the refresh token stops working
    await connect(client);
    await until(() => googleState.events.has(key));
    googleState.accessOk = false; // Google turns the access token down
    googleState.refreshOk = false; // and the refresh token (revoked in the Google account)
    app.db.prepare("UPDATE flights SET dep_gate = 'E1'").run();
    const st = (await client.post("/api/calendar/google/sync")).data;
    expect(st.lastError).toMatch(/connect Google again/);
    expect(st.connected).toBe(true);
  });
});
