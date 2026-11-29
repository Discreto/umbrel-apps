import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fixture, setUp, startApp, type Client, type TestApp } from "./helpers.js";

describe("using a CV in other jobs", () => {
  let app: TestApp, client: Client;
  beforeEach(async () => { app = await startApp(); ({ client } = await setUp(app)); });
  afterEach(async () => { await app.close(); });

  it("lists CVs from other jobs, adds one with its own file and the original upload date, and not twice", async () => {
    const a = (await client.post("/api/jobs", { title: "Backend" })).data.id;
    const b = (await client.post("/api/jobs", { title: "Platform" })).data.id;
    const cv = (await client.upload(a, fixture("cv-example.txt"), "sam.txt", "Sam")).data.id;
    const others = (await client.get(`/api/jobs/${b}/other-cvs`)).data.cvs;
    expect(others).toEqual([expect.objectContaining({ id: cv, label: "Sam", jobTitle: "Backend", fileName: "sam.txt" })]);
    expect((await client.get(`/api/jobs/${a}/other-cvs`)).data.cvs).toEqual([]); // not its own job

    const added = await client.post(`/api/jobs/${b}/candidates/from`, { candidateId: cv });
    expect(added.status).toBe(201);
    const inB = (await client.get(`/api/jobs/${b}/candidates`)).data.candidates;
    const orig = (await client.get(`/api/candidates/${cv}`)).data;
    expect(inB).toHaveLength(1);
    expect(inB[0]).toMatchObject({ label: "Sam", fileName: "sam.txt", createdAt: orig.createdAt, latest: null });
    expect((await client.get(`/api/jobs/${b}/other-cvs`)).data.cvs).toEqual([]); // already there

    // negative: twice, into its own job, unknown CV, malformed id
    expect((await client.post(`/api/jobs/${b}/candidates/from`, { candidateId: cv })).status).toBe(409);
    expect((await client.post(`/api/jobs/${a}/candidates/from`, { candidateId: cv })).status).toBe(400);
    expect((await client.post(`/api/jobs/${b}/candidates/from`, { candidateId: "00000000-0000-0000-0000-000000000000" })).status).toBe(404);
    expect((await client.post(`/api/jobs/${b}/candidates/from`, { candidateId: "../../etc" })).status).toBe(400);

    // each job has its own copy of the file: deleting the copy keeps the original
    expect((await client.del(`/api/candidates/${inB[0].id}`)).status).toBe(200);
    expect((await client.get(`/api/candidates/${cv}/file`)).status).toBe(200);
  });
});
