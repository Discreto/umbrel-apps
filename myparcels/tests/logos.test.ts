import { afterEach, describe, expect, it } from "vitest";
import { carrierDomain, carrierLogoKey, imageType, isPublicAddress, isPublicHostname } from "../server/src/track/logos.js";
import { Client, setUp, startApp, type TestApp } from "./helpers.js";

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...new Array(120).fill(1)]);

describe("carrier logos: names to a fixed list of websites", () => {
  it("maps common carrier names, most specific first", () => {
    expect(carrierLogoKey("PostNL")).toBe("postnl");
    expect(carrierLogoKey("PostNL International Mail")).toBe("postnl");
    expect(carrierLogoKey("DHL Express")).toBe("dhl");
    expect(carrierLogoKey("DHL Parcel NL")).toBe("dhl");
    expect(carrierLogoKey("DPD Netherlands")).toBe("dpd");
    expect(carrierLogoKey("UPS")).toBe("ups");
    expect(carrierLogoKey("GLS")).toBe("gls");
    expect(carrierLogoKey("Deutsche Post")).toBe("deutschepost");
    expect(carrierLogoKey("Groups Express")).toBe(""); // "ups" only as a word
    expect(carrierLogoKey("")).toBe("");
    expect(carrierDomain("postnl")).toBe("postnl.nl");
    expect(carrierDomain("../etc")).toBeNull();
  });
  it("keeps the SSRF checks of the fetcher", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "192.168.178.56", "169.254.169.254", "::1", "fd00::1", "::ffff:10.0.0.1"]) expect(isPublicAddress(ip), ip).toBe(false);
    expect(isPublicAddress("8.8.8.8")).toBe(true);
    for (const h of ["localhost", "umbrel.local", "10.0.0.1", "intranet", "x.internal"]) expect(isPublicHostname(h), h).toBe(false);
    expect(isPublicHostname("postnl.nl")).toBe(true);
    expect(imageType(new TextEncoder().encode("<svg onload=alert(1)>"))).toBeNull();
    expect(imageType(PNG)).toBe("image/png");
  });
});

describe("GET /api/carrier-logo/:key", () => {
  let app: TestApp;
  afterEach(async () => { await app.close(); });

  it("needs a session, takes only known keys, and serves the image", async () => {
    const asked: string[] = [];
    app = await startApp({ carrierLogo: async (d) => { asked.push(d); return d === "postnl.nl" ? { bytes: PNG, type: "image/png" } : null; } });
    expect((await new Client(app.base).get("/api/carrier-logo/postnl")).status).toBe(401);
    const { client } = await setUp(app);
    const r = await client.get("/api/carrier-logo/postnl");
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("image/png");
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    expect((await client.get("/api/carrier-logo/dhl")).status).toBe(404);          // no logo found
    expect((await client.get("/api/carrier-logo/evil.com")).status).toBe(404);     // not a key
    expect((await client.get("/api/carrier-logo/127001")).status).toBe(404);
    expect((await client.get("/api/carrier-logo/..%2F..%2Fsecret.key")).status).toBe(404);
    expect(asked).toEqual(["postnl.nl", "dhl.com"]);                                // only listed domains are fetched
  });
  it("is off without a fetcher (404) and packages carry their logo key", async () => {
    app = await startApp();
    const { client } = await setUp(app);
    expect((await client.get("/api/carrier-logo/postnl")).status).toBe(404);
    const add = await client.post("/api/parcels", { number: "3SABCD1234567", name: "Shoes" });
    expect(add.data.parcel).toMatchObject({ carrier: "PostNL", logo: "postnl" });
  });
});
