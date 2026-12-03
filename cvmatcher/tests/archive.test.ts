import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addPerson, Client, setUp, startApp, type TestApp } from "./helpers.js";

let app: TestApp; let client: Client;
beforeEach(async () => { app = await startApp(); ({ client } = await setUp(app)); });
afterEach(async () => { await app.close(); });

describe("applied, archive and links on your own jobs", () => {
  it("marks a job as applied, archives it with how it ended, lists it in the archive and brings it back", async () => {
    const id = (await client.post("/api/jobs", { title: "Security Officer" })).data.id as string;
    const keep = (await client.post("/api/jobs", { title: "Risk Analyst" })).data.id as string;
    const a = await client.patch(`/api/jobs/${id}/status`, { applied: true });
    expect(a.status).toBe(200);
    expect(typeof a.data.appliedAt).toBe("number");
    const arch = await client.patch(`/api/jobs/${id}/status`, { outcome: "rejected" });
    expect(arch.data).toMatchObject({ outcome: "rejected", appliedAt: a.data.appliedAt });
    expect((await client.get("/api/jobs")).data.jobs.map((j: any) => j.id)).toEqual([keep]);
    const archive = (await client.get("/api/jobs?archived=1")).data;
    expect(archive.total).toBe(1);
    expect(archive.jobs[0]).toMatchObject({ id, outcome: "rejected" });
    expect((await client.patch(`/api/jobs/${id}/status`, { outcome: null })).data.archivedAt).toBeNull();
    expect((await client.get("/api/jobs")).data.total).toBe(2);
    // bad outcome, extra field: 400
    expect((await client.patch(`/api/jobs/${id}/status`, { outcome: "won" })).status).toBe(400);
    expect((await client.patch(`/api/jobs/${id}/status`, { applied: true, owner: "x" })).status).toBe(400);
  });

  it("keeps a link to the posting for a job you added: https only", async () => {
    const id = (await client.post("/api/jobs", { title: "Analyst" })).data.id as string;
    const put = (url: string) => client.put(`/api/jobs/${id}`, { title: "Analyst", postingText: "", criteria: [], url });
    expect((await put("https://jobs.example.com/123")).status).toBe(200);
    expect((await client.get(`/api/jobs/${id}`)).data.url).toBe("https://jobs.example.com/123");
    for (const bad of ["javascript:alert(1)", "http://jobs.example.com/1", "https://user:pw@example.com/", "not a link"]) expect((await put(bad)).status, bad).toBe(400);
    expect((await put("")).status).toBe(200);
    expect((await client.get(`/api/jobs/${id}`)).data.url).toBe("");
  });

  it("other people can't see or change your job's status (404), and it needs a session (401)", async () => {
    const id = (await client.post("/api/jobs", { title: "Mine" })).data.id as string;
    const other = await addPerson(app, client, "erin");
    expect((await other.client.patch(`/api/jobs/${id}/status`, { outcome: "offer" })).status).toBe(404);
    expect((await other.client.get("/api/jobs?archived=1")).data.total).toBe(0);
    const anon = new Client(app.base);
    expect((await anon.patch(`/api/jobs/${id}/status`, { applied: true })).status).toBe(401);
    expect((await anon.get("/api/jobs?archived=1")).status).toBe(401);
  });
});
