import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addPerson, fixture, honestAnswer, setUp, startApp, type Client, type TestApp } from "./helpers.js";

// Each person has their own jobs, CVs and assessments: other people's are "not found" [A01-2].
describe("each person's own data", () => {
  let app: TestApp, admin: Client, other: Client, otherId: string, job: string, cv: string;
  beforeEach(async () => {
    app = await startApp();
    ({ client: admin } = await setUp(app));
    ({ client: other, id: otherId } = await addPerson(app, admin));
    job = (await admin.post("/api/jobs", { title: "Backend" })).data.id;
    await admin.put(`/api/jobs/${job}`, { title: "Backend", postingText: "TypeScript role", criteria: [{ text: "TypeScript", weight: 3, mustHave: false }] });
    cv = (await admin.upload(fixture("cv-example.txt"), "alex.txt", "Alex")).data.id;
  });
  afterEach(async () => { await app.close(); });

  it("lists only your own jobs and CVs", async () => {
    expect((await other.get("/api/jobs")).data).toMatchObject({ total: 0, jobs: [] });
    expect((await other.get("/api/candidates")).data.cvs).toEqual([]);
    expect((await other.get("/api/overview")).data.cvs).toEqual([]);
    expect((await admin.get("/api/jobs")).data.total).toBe(1);
  });

  it("answers 404 for someone else's job, CV and assessment, for reading and changing", async () => {
    app.ai.respond = (call) => honestAnswer(call);
    const a = (await admin.post(`/api/jobs/${job}/candidates/${cv}/assess`, {})).data.id as string;
    expect(a).toBeTruthy();
    for (const url of [
      `/api/jobs/${job}`, `/api/jobs/${job}/candidates`, `/api/candidates/${cv}`, `/api/candidates/${cv}/text`,
      `/api/candidates/${cv}/file`, `/api/assessments/${a}`, `/api/jobs/${job}/candidates/${cv}/improve`,
    ]) expect((await other.get(url)).status, url).toBe(404);
    expect((await other.put(`/api/jobs/${job}`, { title: "Mine now", postingText: "", criteria: [] })).status).toBe(404);
    expect((await other.req("PATCH", `/api/candidates/${cv}`, { json: { label: "Mine" } })).status).toBe(404);
    expect((await other.put(`/api/assessments/${a}/ratings`, { ratings: { x: 1 } })).status).toBe(404);
    expect((await other.post(`/api/jobs/${job}/assess-all`, {})).status).toBe(404);
    expect((await other.del(`/api/jobs/${job}`)).status).toBe(404);
    expect((await other.del(`/api/candidates/${cv}`)).status).toBe(404);
    // and their own CV can't be assessed against my job
    const theirs = (await other.upload(fixture("cv-example.txt"), "b.txt", "Bruno")).data.id as string;
    expect((await other.post(`/api/jobs/${job}/candidates/${theirs}/assess`, {})).status).toBe(404);
    expect((await admin.post(`/api/jobs/${job}/candidates/${theirs}/assess`, {})).status).toBe(404);
    expect((await admin.get(`/api/jobs/${job}`)).data.title).toBe("Backend"); // untouched
  });

  it("lets two people upload the same CV, and exports and deletes only your own", async () => {
    expect((await other.upload(fixture("cv-example.txt"), "same.txt", "Same")).status).toBe(201);
    const ex = (await other.get("/api/export/all")).data;
    expect(ex.cvs.map((c: { label: string }) => c.label)).toEqual(["Same"]);
    expect(ex.jobs).toEqual([]);
    expect((await other.post("/api/data/delete-all", { confirm: "DELETE" })).status).toBe(200);
    expect((await admin.get("/api/candidates")).data.cvs).toHaveLength(1);
    expect((await admin.get("/api/jobs")).data.total).toBe(1);
  });

  it("keeps the AI settings for admins", async () => {
    expect((await other.put("/api/settings/ai", { apiKey: "sk-ant-" + "x".repeat(30), model: "claude-sonnet-4-5" })).status).toBe(403);
    expect((await other.post("/api/settings/ollama/models", { url: "http://ollama:11434" })).status).toBe(403);
    expect((await other.put("/api/settings/ai/ollama", { url: "http://ollama:11434", model: "llama3" })).status).toBe(403);
    expect((await other.del("/api/settings/ai-key")).status).toBe(403);
    expect((await other.get("/api/settings")).status).toBe(200);
  });

  it("removing a person deletes their CVs and CV files", async () => {
    const theirs = (await other.upload(fixture("cv-example.txt"), "b.txt", "Bruno")).data.id as string;
    const before = fs.readdirSync(path.join(app.dataDir, "uploads")).length;
    expect(before).toBe(2);
    expect((await admin.del(`/api/admin/users/${otherId}`)).status).toBe(200);
    expect(fs.readdirSync(path.join(app.dataDir, "uploads"))).toHaveLength(1);
    expect((await admin.get(`/api/candidates/${theirs}`)).status).toBe(404);
    expect((await admin.get(`/api/candidates/${cv}`)).status).toBe(200);
  });
});
