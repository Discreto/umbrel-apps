import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { migrate } from "../server/src/db.js";
import { fixture, setUp, startApp, type Client, type TestApp } from "./helpers.js";

describe("one CV list, every job checked against every CV", () => {
  let app: TestApp, client: Client;
  beforeEach(async () => { app = await startApp(); ({ client } = await setUp(app)); });
  afterEach(async () => { await app.close(); });

  it("uploads a CV once and shows it in every job; deleting a job keeps the CV", async () => {
    const a = (await client.post("/api/jobs", { title: "Backend" })).data.id;
    const b = (await client.post("/api/jobs", { title: "Platform" })).data.id;
    const up = await client.upload(fixture("cv-example.txt"), "sam.txt", "Sam");
    expect(up.status).toBe(201);
    for (const j of [a, b]) expect((await client.get(`/api/jobs/${j}/candidates`)).data.candidates).toEqual([expect.objectContaining({ id: up.data.id, label: "Sam", latest: null })]);
    expect((await client.get("/api/candidates")).data.cvs).toEqual([expect.objectContaining({ id: up.data.id, label: "Sam", fileName: "sam.txt", jobsAssessed: 0, best: null })]);
    // the same CV twice is refused
    expect((await client.upload(fixture("cv-example.txt"), "again.txt", "Again")).status).toBe(409);
    // rename, with validation
    expect((await client.req("PATCH", `/api/candidates/${up.data.id}`, { json: { label: "My CV 2026" } })).status).toBe(200);
    expect((await client.req("PATCH", `/api/candidates/${up.data.id}`, { json: { label: "" } })).status).toBe(400);
    expect((await client.get(`/api/candidates/${up.data.id}`)).data.label).toBe("My CV 2026");
    expect((await client.del(`/api/jobs/${a}`)).status).toBe(200);
    expect((await client.get(`/api/candidates/${up.data.id}/file`)).status).toBe(200);
  });

  it("assess all CVs queues every CV for the job and skips ones already waiting", async () => {
    const job = (await client.post("/api/jobs", { title: "Backend" })).data.id;
    expect((await client.post(`/api/jobs/${job}/assess-all`, {})).status).toBe(400); // no criteria yet
    await client.put(`/api/jobs/${job}`, { title: "Backend", criteria: [{ text: "TypeScript", weight: 3, mustHave: false }] });
    await client.upload(fixture("cv-example.txt"), "a.txt", "A");
    const other = fixture("cv-example.txt").toString("utf8").replace("Alex Example", "Bea Example").replace("7 years", "9 years");
    expect((await client.upload(Buffer.from(other), "b.txt", "B")).status).toBe(201);
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => { release = r; });
    app.ai.respond = async () => { await gate; return { criteria: [], summary: "", concerns: [], injection_suspected: false }; };
    const r = await client.post(`/api/jobs/${job}/assess-all`, {});
    expect(r.status).toBe(202);
    expect(r.data.queued).toBe(2);
    expect((await client.post(`/api/jobs/${job}/assess-all`, {})).data.queued).toBe(0); // already waiting
    const st = (await client.get(`/api/jobs/${job}/candidates`)).data;
    expect(st.work.map((w: { status: string }) => w.status).sort()).toEqual(["queued", "running"]);
    expect(st.busy).toMatchObject({ what: "assess" });
    release();
    let done = st;
    for (let i = 0; i < 100 && done.work.some((w: { status: string }) => w.status !== "done" && w.status !== "failed"); i++) { await new Promise((ok) => setTimeout(ok, 20)); done = (await client.get(`/api/jobs/${job}/candidates`)).data; }
    expect(done.candidates.every((c: { latest: unknown }) => c.latest)).toBe(true);
    expect((await client.get("/api/candidates")).data.cvs.every((c: { jobsAssessed: number }) => c.jobsAssessed === 1)).toBe(true);
  });
});

describe("migration to one CV list (v4)", () => {
  it("merges copies of the same CV, keeps their assessments and CV help, and leaves no broken references", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cvm-mig-"));
    const db = new DatabaseSync(path.join(dir, "t.sqlite"));
    db.exec("PRAGMA foreign_keys = ON;");
    // build the 1.7 schema (versions 1-3) by marking the later ones as done for now
    db.exec("CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, applied_at INTEGER NOT NULL); INSERT INTO schema_migrations VALUES (4, 0), (5, 0), (6, 0), (7, 0);");
    migrate(db);
    db.exec("DELETE FROM schema_migrations WHERE version IN (4, 5, 6, 7);");
    const now = 1_700_000_000_000;
    db.exec(`INSERT INTO jobs VALUES ('j1', 'Backend', '', ${now}, ${now}), ('j2', 'Platform', '', ${now}, ${now});`);
    const cand = db.prepare("INSERT INTO candidates VALUES (?, ?, ?, 'cv.txt', ?, 'txt', 10, ?, 0, ?)");
    cand.run("c1", "j1", "Sam", "a".repeat(32) + ".bin", "same text", now);
    cand.run("c2", "j2", "Sam", "b".repeat(32) + ".bin", "same text", now); // copy
    cand.run("c3", "j2", "Other", "c".repeat(32) + ".bin", "other text", now + 1);
    const asm = db.prepare("INSERT INTO assessments (id, candidate_id, job_id, created_at, model, criteria_snapshot, result_json, ai_score, ai_confidence, status) VALUES (?, ?, ?, ?, 'm', '[]', '{}', ?, 50, 'ai_draft')");
    asm.run("a1", "c1", "j1", now, 60);
    asm.run("a2", "c2", "j2", now, 80);
    db.exec(`INSERT INTO cv_insights VALUES ('c2', 'tips', ${now}, 'm', '{"summary":"x","tips":[]}');`);
    db.exec(`INSERT INTO job_postings (id, source, external_id, title, url, description, fetched_at) VALUES ('p1', 'remotive', '1', 'T', 'https://x', 'd', ${now});`);
    db.exec(`INSERT INTO posting_matches VALUES ('c1', 'p1', 70, 60, '{}', 'm', ${now}), ('c2', 'p1', 90, 80, '{}', 'm', ${now});`);

    migrate(db);

    expect((db.prepare("SELECT id FROM candidates ORDER BY id").all() as { id: string }[]).map((r) => r.id)).toEqual(["c1", "c3"]);
    expect(db.prepare("SELECT id, candidate_id, job_id FROM assessments ORDER BY id").all()).toEqual([
      { id: "a1", candidate_id: "c1", job_id: "j1" }, { id: "a2", candidate_id: "c1", job_id: "j2" }]);
    expect(db.prepare("SELECT candidate_id, job_id, kind FROM cv_insights").all()).toEqual([{ candidate_id: "c1", job_id: "j2", kind: "tips" }]);
    expect(db.prepare("SELECT candidate_id FROM posting_matches").all()).toEqual([{ candidate_id: "c1" }]);
    expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
    expect(db.prepare("PRAGMA foreign_keys").get()).toEqual({ foreign_keys: 1 });
    // deleting a job keeps the CV now; deleting the CV removes its assessments
    db.exec("DELETE FROM jobs WHERE id = 'j2';");
    expect((db.prepare("SELECT COUNT(*) AS n FROM candidates").get() as { n: number }).n).toBe(2);
    db.exec("DELETE FROM candidates WHERE id = 'c1';");
    expect((db.prepare("SELECT COUNT(*) AS n FROM assessments").get() as { n: number }).n).toBe(0);
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
