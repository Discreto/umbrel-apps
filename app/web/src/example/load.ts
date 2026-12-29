/**
 * "Show me an example": fills an empty app with made-up data so you can look around.
 * Three years of invented ING and Revolut transactions, the holidays found in them, a made-up
 * annuity mortgage, shared subscriptions with invented names and a few accounts.
 * Nothing here is real. The data is marked as an example and "Remove example data" deletes all of it.
 * This file and the two CSVs are a separate chunk, only downloaded when the button is pressed.
 */
import { EXAMPLE_EVENTS, EXAMPLE_PART } from "./mortgage";
import ing from "./ing.csv?raw";
import revolut from "./revolut.csv?raw";

async function call(path: string, init?: RequestInit) {
  const res = await fetch(`/api${path}`, init);
  const data = await res.json();
  if (!res.ok) throw new Error(data?.detail || `Request failed (${res.status})`);
  return data;
}
const json = (method: string, path: string, body: unknown) => call(path, { method, body: JSON.stringify(body), headers: { "Content-Type": "application/json" } });

export async function loadExample() {
  await call("/example/start", { method: "POST" });
  for (const [name, text] of [["example-ing.csv", ing], ["example-revolut.csv", revolut]]) {
    const form = new FormData();
    form.append("file", new File([text], name));
    form.append("account", "");
    await call("/import", { method: "POST", body: form });
  }
  const names: Record<string, string> = { IT: "Rome & Florence", PT: "Portugal", ES: "Barcelona", GR: "Greek islands", GB: "London weekend" };
  const shift = (iso: string, d: number) => { const x = new Date(iso + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + d); return x.toISOString().slice(0, 10); };
  for (const s of await call("/trips/suggestions"))
    await json("POST", "/trips", { name: `${names[s.country] || s.name} ${s.startDate.slice(0, 4)}`, country: s.country, startDate: shift(s.startDate, -1), endDate: shift(s.endDate, 1) });
  const trips: { id: number; name: string }[] = await call("/trips");
  const tx = (await call("/transactions?limit=500&q=Air")).items.concat((await call("/transactions?limit=500&q=Transavia")).items);
  const link = (who: string, trip: string) => { const t = tx.find((x: any) => x.counterparty.startsWith(who)), tr = trips.find((x) => x.name === trip); return t && tr ? json("PATCH", `/transactions/${t.id}`, { tripId: tr.id }) : null; };
  await link("TAP Air", "Portugal 2025");
  await link("Transavia", "Rome & Florence 2024");

  const part = await json("POST", "/mortgage/parts", EXAMPLE_PART);
  for (const e of EXAMPLE_EVENTS) await json("POST", "/mortgage/events", { partId: part.id, ...e });

  const subs = (await call("/subscriptions")).items as { key: string; name: string }[];
  const key = (n: string) => subs.find((i) => i.name.toLowerCase().startsWith(n))?.key ?? null;
  const add = async (body: Record<string, unknown>, payers: Record<number, string>) => {
    const r = await json("PUT", "/subscriptions", { period: "yearly", payDay: "", notes: "", shared: true, hidden: false, ended: false, amountCents: null, ...body });
    for (const [y, who] of Object.entries(payers)) await json("PUT", `/subscriptions/${r.id}/payers`, { year: Number(y), payer: who });
  };
  await add({ key: key("disney"), name: "Disney+", payDay: "26 Sep" }, { 2024: "Us", 2025: "Us", 2026: "Us", 2027: "Sam", 2028: "Jo & Kim" });
  await add({ key: key("hbo"), name: "HBO Max", payDay: "26 Aug", notes: "Paid yearly" }, { 2024: "Us", 2025: "Us", 2026: "Us", 2027: "Jo & Kim", 2028: "Sam" });
  await add({ key: key("spotify"), name: "Spotify Family", period: "monthly", payDay: "6th of each month" }, { 2024: "Us", 2025: "Us", 2026: "Us", 2027: "Us" });
  await add({ name: "Cloud storage", amountCents: 3000, payDay: "13 Oct", notes: "Paid yearly" }, { 2024: "Jo & Kim", 2025: "Jo & Kim", 2026: "Sam", 2027: "Us" });
  await add({ name: "Sports channel", amountCents: 2500, period: "monthly", payDay: "1st of each month" }, { 2024: "Sam", 2025: "Jo & Kim", 2026: "Jo & Kim", 2027: "Sam" });

  await json("PUT", "/settings", { property_value_cents: 45000000 });
  for (const a of [{ account: "NL11INGB0001234567", name: "Joint account", kind: "bank" }, { account: "Revolut", name: "Revolut", kind: "bank" },
    { account: "Spaarrekening", name: "Savings", kind: "savings", manualBalanceCents: 2640000 }, { account: "Broker", name: "Investments", kind: "investment", manualBalanceCents: 1825000 }])
    await json("PUT", "/accounts", { manualBalanceCents: null, hidden: false, ...a });
  for (const h of [{ name: "World index fund", ticker: "WRLD", kind: "fund", quantityE8: 120e8, priceE4: 1184000, costCents: 1098000 }, { name: "Example Chips NV", ticker: "CHIP", kind: "share", quantityE8: 8e8, priceE4: 2105000, costCents: 179200 },
    { name: "Bitcoin", ticker: "BTC", kind: "crypto", quantityE8: 2500000, priceE4: 800000000, costCents: 125000 }, { name: "Cash at the broker", kind: "cash", quantityE8: 358e8 }])
    await json("POST", "/holdings", { account: "Broker", ...h });
  const year = new Date().getFullYear();
  for (const [date, broker, savings, home] of [[`${year - 2}-01-15`, 900000, 1400000, 41000000], [`${year - 1}-01-15`, 1240000, 1850000, 42500000], [`${year}-01-15`, 1530000, 2230000, 44000000]] as const) {
    await json("POST", "/valuations", { subject: "account", account: "Broker", date, valueCents: broker });
    await json("POST", "/valuations", { subject: "account", account: "Spaarrekening", date, valueCents: savings });
    await json("POST", "/valuations", { subject: "home", date, valueCents: home });
  }
  await json("POST", "/goals", { name: "New kitchen", targetCents: 3000000, targetDate: `${year + 1}-09-01`, account: "Spaarrekening" });
  await json("POST", "/goals", { name: "Trip to Japan", targetCents: 600000, targetDate: `${year + 2}-04-01`, savedCents: 215000 });
  for (const [name, color, words] of [["Commute", "#1570ef", ["NS Groep", "GVB"]], ["Eating out", "#f79009", ["Restaurant Moeders", "Cafe de Jaren", "Thuisbezorgd"]], ["New flat", "#12b76a", ["IKEA", "Coolblue"]]] as const) {
    const { id } = await json("POST", "/tags", { name, color });
    for (const q of words) await json("POST", "/transactions/tag", { tagId: id, add: true, filter: { q } });
  }
}
