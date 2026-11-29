import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { requirementLines } from "../server/src/cv/requirements.js";
import { setUp, startApp, type Client, type TestApp } from "./helpers.js";

const POSTING = `Senior Backend Developer

About us
We build payment software and we are growing fast in Amsterdam.

Responsibilities:
- Design and run our APIs
- Mentor two junior developers

Requirements:
- At least 5 years of experience with TypeScript and Node.js
- Experience with PostgreSQL
• Fluent English

Nice to have:
- Kubernetes
- Dutch

What we offer:
- 30 holidays
`;

describe("requirements from a file", () => {
  it("turns the requirement bullets into criteria, nice-to-haves with a low weight, and skips other sections", () => {
    const r = requirementLines(POSTING);
    expect(r.map((x) => x.text)).toEqual([
      "At least 5 years of experience with TypeScript and Node.js", "Experience with PostgreSQL", "Fluent English", "Kubernetes", "Dutch",
    ].filter((t) => t.length >= 8));
    expect(r[0]).toMatchObject({ weight: 3, mustHave: true });
    expect(r.find((x) => x.text === "Kubernetes")).toMatchObject({ weight: 1, mustHave: false });
    expect(r.some((x) => /holidays|Mentor/.test(x.text))).toBe(false);
  });
  it("caps the list at 30 and drops duplicates", () => {
    const many = "Requirements:\n" + Array.from({ length: 50 }, (_, i) => `- Skill number ${i}`).join("\n") + "\n- Skill number 1";
    const r = requirementLines(many);
    expect(r).toHaveLength(30);
    expect(new Set(r.map((x) => x.text)).size).toBe(30);
  });
});

describe("POST /api/jobs/:id/requirements-file", () => {
  let app: TestApp, client: Client;
  beforeEach(async () => { app = await startApp(); ({ client } = await setUp(app)); });
  afterEach(async () => { await app.close(); });
  const send = (jobId: string, body: Buffer | string, type = "application/octet-stream") =>
    client.req("POST", `/api/jobs/${jobId}/requirements-file`, { body, headers: { "content-type": type } });

  it("reads the file into text and suggested criteria, without storing it", async () => {
    const job = await client.post("/api/jobs", { title: "Backend" });
    const r = await send(job.data.id, Buffer.from(POSTING));
    expect(r.status).toBe(200);
    expect(r.data.text).toContain("Senior Backend Developer");
    expect(r.data.suggestions.length).toBeGreaterThanOrEqual(3);
    expect(app.ai.calls).toHaveLength(0); // no AI involved
  });
  it("refuses other file types, empty files and unknown jobs (negative)", async () => {
    const job = await client.post("/api/jobs", { title: "Backend" });
    expect((await send(job.data.id, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]))).status).toBe(415);
    expect((await send(job.data.id, "")).status).toBe(413);
    expect((await send("00000000000000000000000000000000", Buffer.from(POSTING))).status).toBe(404);
    client.cookie = "";
    expect((await send(job.data.id, Buffer.from(POSTING))).status).toBe(401);
  });
});
