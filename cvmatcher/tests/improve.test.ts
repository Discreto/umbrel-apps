import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { keywordCheck } from "../server/src/ai/improve.js";
import { fixture, setUp, startApp, type Client, type TestApp } from "./helpers.js";

const CV = "Alex Example\nExperience\nBuilt REST APIs in TypeScript and Node.js. Ran PostgreSQL databases for 2 million users.\nEducation\nBSc\nSkills\nDocker";

describe("keyword check (no AI)", () => {
  it("lists the job's terms, requirements first, and which the CV has", () => {
    const k = keywordCheck("We need Kubernetes, Terraform and TypeScript skills.", [{ text: "PostgreSQL" }, { text: "Kubernetes in production" }], CV);
    const by = Object.fromEntries(k.terms.map((t) => [t.term.toLowerCase(), t]));
    expect(by.postgresql).toMatchObject({ inCv: true, inRequirements: true });
    expect(by.kubernetes).toMatchObject({ inCv: false, inRequirements: true });
    expect(by.typescript?.inCv).toBe(true);
    expect(by.terraform?.inCv).toBe(false);
    expect(by.we).toBeUndefined(); // stopwords are left out
    expect(k.coverage).toBeGreaterThan(0);
    expect(k.coverage).toBeLessThan(100);
    expect(k.checks.find((c) => c.label === "Education section")?.ok).toBe(true);
    expect(k.checks.find((c) => c.label === "Length")?.ok).toBe(false); // short
  });
  it("handles empty and huge input without blowing up", () => {
    expect(keywordCheck("", [], "").terms).toEqual([]);
    const big = "a".repeat(200_000) + " Kubernetes";
    const t0 = Date.now();
    keywordCheck(big, [{ text: big.slice(0, 300) }], big);
    expect(Date.now() - t0).toBeLessThan(2000);
  });
});

describe("Improve: CV tips and interview preparation", () => {
  let app: TestApp, client: Client, job: string, cv: string;
  beforeEach(async () => {
    app = await startApp();
    ({ client } = await setUp(app));
    job = (await client.post("/api/jobs", { title: "Backend" })).data.id;
    await client.put(`/api/jobs/${job}`, { title: "Backend", postingText: "We look for a Kubernetes and TypeScript developer.", criteria: [{ text: "Kubernetes in production", weight: 3, mustHave: true }] });
    cv = (await client.upload(fixture("cv-example.txt"), "alex.txt", "Alex")).data.id;
  });
  afterEach(async () => { await app.close(); });

  it("gives the keyword check without the AI", async () => {
    const r = await client.get(`/api/jobs/${job}/candidates/${cv}/improve`);
    expect(r.status).toBe(200);
    expect(r.data.keywords.terms.length).toBeGreaterThan(0);
    expect(r.data.insights).toEqual({ tips: null, interview: null });
    expect(app.ai.calls).toHaveLength(0);
  });

  it("stores tips, shows a 'current' passage only when it's really in the CV, and masks contact details for the AI", async () => {
    app.ai.respond = () => ({
      summary: "Good fit.",
      tips: [
        { requirement: "Kubernetes in production", kind: "reword", advice: "Name Kubernetes.", current: "Built CI/CD pipelines with GitHub Actions and Docker for 12 services.", suggested: "Built CI/CD with Docker and Kubernetes basics." },
        { requirement: "General", kind: "reword", advice: "x", current: "Won the Nobel prize in physics.", suggested: "y" },
        { requirement: "Cloud", kind: "add_if_true", advice: "Add Terraform if you used it.", current: "", suggested: "Terraform" },
      ],
    });
    const r = await client.post(`/api/jobs/${job}/candidates/${cv}/improve/tips`, {});
    expect(r.status).toBe(201);
    expect(app.ai.calls[0]!.user).not.toContain("alex.example@example.invalid");
    const tips = (await client.get(`/api/jobs/${job}/candidates/${cv}/improve`)).data.insights.tips;
    expect(tips.model).toBe("fake-model");
    expect(tips.result.tips[0]).toMatchObject({ currentFound: true, current: expect.stringContaining("Built CI/CD pipelines with GitHub Actions and Docker for 12 services") });
    expect(tips.result.tips[1]).toMatchObject({ currentFound: false, current: "" }); // invented quote dropped
    // a second run replaces the first
    app.ai.respond = () => ({ summary: "Again.", tips: [] });
    await client.post(`/api/jobs/${job}/candidates/${cv}/improve/tips`, {});
    expect((await client.get(`/api/jobs/${job}/candidates/${cv}/improve`)).data.insights.tips.result.summary).toBe("Again.");
    expect((app.db.prepare("SELECT COUNT(*) AS n FROM cv_insights").get() as { n: number }).n).toBe(1);
  });

  it("stores interview preparation; deleting the CV deletes it", async () => {
    app.ai.respond = () => ({ questions: [{ question: "Tell me about Kubernetes.", why: "Must-have.", talking_points: ["Docker for 12 services"] }], ask_them: ["How big is the team?"] });
    expect((await client.post(`/api/jobs/${job}/candidates/${cv}/improve/interview`, {})).status).toBe(201);
    const prep = (await client.get(`/api/jobs/${job}/candidates/${cv}/improve`)).data.insights.interview.result;
    expect(prep).toEqual({ questions: [{ question: "Tell me about Kubernetes.", why: "Must-have.", talkingPoints: ["Docker for 12 services"] }], askThem: ["How big is the team?"] });
    expect((await client.del(`/api/candidates/${cv}`)).status).toBe(200);
    expect((app.db.prepare("SELECT COUNT(*) AS n FROM cv_insights").get() as { n: number }).n).toBe(0);
  });

  it("rejects bad AI output, unknown kinds and unknown CVs", async () => {
    app.ai.respond = () => ({ nonsense: true });
    expect((await client.post(`/api/jobs/${job}/candidates/${cv}/improve/tips`, {})).status).toBe(502);
    expect((await client.post(`/api/jobs/${job}/candidates/${cv}/improve/cover-letter`, {})).status).toBe(404);
    expect((await client.get(`/api/jobs/${job}/candidates/00000000-0000-0000-0000-000000000000/improve`)).status).toBe(404);
    expect((await client.post(`/api/jobs/${job}/candidates/../../etc/improve/tips`, {})).status).toBeGreaterThanOrEqual(400);
    expect((app.db.prepare("SELECT COUNT(*) AS n FROM cv_insights").get() as { n: number }).n).toBe(0);
  });

  it("runs in the background with a local model; requests wait in line", async () => {
    Object.assign(app.ai, { local: true });
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => { release = r; });
    app.ai.respond = async (call) => { await gate; return call.tool.name === "record_cv_tips" ? { summary: "Local.", tips: [] } : { questions: [], ask_them: [] }; };
    const url = `/api/jobs/${job}/candidates/${cv}/improve`;
    expect((await client.post(`${url}/tips`, {})).status).toBe(202);
    let st = (await client.get(url)).data;
    expect(st.status.tips.status).toBe("running");
    expect(st.busy).toMatchObject({ what: "tips", cvId: cv });
    expect((await client.post(`${url}/interview`, {})).status).toBe(202); // waits in line
    expect((await client.get(url)).data.status.interview).toMatchObject({ status: "queued", position: 1 });
    release();
    for (let i = 0; i < 100 && st.status.interview.status !== "done"; i++) { await new Promise((r) => setTimeout(r, 20)); st = (await client.get(url)).data; }
    expect(st.status.tips.status).toBe("done");
    expect(st.status.interview.status).toBe("done");
    expect(st.insights.tips.result.summary).toBe("Local.");
  });
});
