import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Client, fixture, setUp, startApp, type TestApp } from "./helpers.js";

describe("CV shown as PDF, stopping AI work", () => {
  let app: TestApp, client: Client;
  beforeEach(async () => { app = await startApp(); ({ client } = await setUp(app)); });
  afterEach(async () => { await app.close(); });

  it("a PDF CV is shown inline with a locked-down policy; other CVs and strangers get nothing", async () => {
    const pdf = (await client.upload(fixture("cv-example.pdf"), "cv.pdf", "PDF CV")).data.id;
    const txt = (await client.upload(fixture("cv-example.txt"), "cv.txt", "Text CV")).data.id;
    const r = await client.req("GET", `/api/candidates/${pdf}/view`);
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("application/pdf");
    expect(r.headers.get("content-disposition")).toMatch(/^inline/);
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    expect(r.headers.get("content-security-policy")).toBe("frame-ancestors 'self'");
    expect((await client.get(`/api/candidates/${pdf}/text`)).data.fileType).toBe("pdf");
    expect((await client.req("GET", `/api/candidates/${txt}/view`)).status).toBe(404);
    expect((await client.req("GET", "/api/candidates/nope/view")).status).toBe(404);
    expect((await new Client(app.base).req("GET", `/api/candidates/${pdf}/view`)).status).toBe(401);
  });

  it("stop: nothing running is a no-op; bad requests are refused; the feed reports its progress", async () => {
    expect((await client.post("/api/jobfeed/stop")).data).toEqual({ stopped: false });
    const job = (await client.post("/api/jobs", { title: "Backend" })).data.id;
    const cv = (await client.upload(fixture("cv-example.txt"), "cv.txt", "CV")).data.id;
    expect((await client.post(`/api/jobs/${job}/work/stop`, { kind: "assess", cvId: cv })).data).toEqual({ stopped: false });
    expect((await client.post(`/api/jobs/${job}/work/stop`, { kind: "delete-everything", cvId: cv })).status).toBe(400);
    expect((await client.post("/api/jobs/nope/work/stop", { kind: "assess", cvId: cv })).status).toBe(404);
    expect((await client.post(`/api/jobs/${job}/work/stop-all`)).data).toEqual({ stopped: 0 });
    const feed = (await client.get("/api/jobfeed")).data;
    expect(feed.progress).toBeNull();
    expect(feed.running).toBe(false);
    expect((await new Client(app.base).post("/api/jobfeed/stop")).status).toBe(401);
  });
});
