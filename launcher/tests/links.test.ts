import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanLink } from "../server/src/routes/links.js";
import { setUp, startApp, type Client, type TestApp } from "./helpers.js";

describe("tiles", () => {
  it("accepts only plain http(s) links", () => {
    expect(cleanLink("myparcels.example.com")).toBe("https://myparcels.example.com/");
    expect(cleanLink("http://192.168.178.56:8123")).toBe("http://192.168.178.56:8123/");
    for (const bad of ["", "javascript:alert(1)", "data:text/html,x", "https://u:p@x.example.com", "ftp://x.example.com", "x".repeat(501)]) expect(cleanLink(bad), bad).toBeNull();
  });

  let app: TestApp, client: Client;
  beforeEach(async () => { app = await startApp(); ({ client } = await setUp(app)); });
  afterEach(async () => { await app.close(); });

  it("adds, edits, reorders and removes tiles", async () => {
    const a = await client.post("/api/links", { name: "MyParcels", url: "myparcels.example.com", note: "Packages", icon: "myparcels" });
    expect(a.status).toBe(201);
    expect(a.data.link).toMatchObject({ name: "MyParcels", url: "https://myparcels.example.com/", icon: "myparcels", position: 0 });
    const b = await client.post("/api/links", { name: "Home Assistant", url: "https://ha.example.com" });
    expect(b.data.link.position).toBe(1);
    expect((await client.post("/api/links", { name: "Again", url: "https://ha.example.com" })).status).toBe(400); // no duplicates
    expect((await client.post("/api/links", { name: "x", url: "https://x.example.com", icon: "evil" })).status).toBe(400);
    expect((await client.req("PATCH", `/api/links/${b.data.link.id}`, { json: { name: "HA" } })).data.link).toMatchObject({ name: "HA", url: "https://ha.example.com/" });
    expect((await client.req("PATCH", `/api/links/${b.data.link.id}`, { json: { url: "javascript:x" } })).status).toBe(400);
    expect((await client.req("PUT", "/api/links-order", { json: { ids: [b.data.link.id, a.data.link.id] } })).status).toBe(200);
    expect((await client.get("/api/links")).data.links.map((l: { name: string }) => l.name)).toEqual(["HA", "MyParcels"]);
    expect((await client.req("PUT", "/api/links-order", { json: { ids: [b.data.link.id] } })).status).toBe(400); // every tile once
    expect((await client.del(`/api/links/${a.data.link.id}`)).status).toBe(200);
    expect((await client.get("/api/links")).data.links).toHaveLength(1);
  });

  it("knows the icons of the new store apps", async () => {
    for (const icon of ["mycollections", "mypictures", "myflights"])
      expect((await client.post("/api/links", { name: icon, url: `https://${icon}.example.com`, icon })).status).toBe(201);
  });

  it("exports and deletes everything", async () => {
    await client.post("/api/links", { name: "Files", url: "https://files.example.com" });
    const ex = await client.get("/api/export/all");
    expect(ex.status).toBe(200);
    expect(ex.text).toContain("files.example.com");
    expect((await client.post("/api/data/delete-all", { confirm: "DELETE" })).status).toBe(200);
    expect((await client.get("/api/links")).data.links).toEqual([]);
  });
});
