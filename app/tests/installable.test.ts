import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/** Android only offers "Install app" when all of this holds; the same check in every app. */
const WEB = path.join(import.meta.dirname, "..", "web");
const read = (f: string) => fs.readFileSync(path.join(WEB, f));
interface Icon { src: string; sizes: string; type: string; purpose?: string }
const manifest = JSON.parse(read("public/manifest.webmanifest").toString()) as { name: string; short_name: string; start_url: string; display: string; icons: Icon[] };

describe("installable on a phone", () => {
  it("has a name, opens in its own window and has 192 and 512 px icons, plain and maskable", () => {
    expect(manifest.name).not.toBe("");
    expect(manifest.start_url.startsWith("/")).toBe(true);
    expect(manifest.display).toBe("standalone");
    const pngs = manifest.icons.filter((i) => i.type === "image/png");
    expect(pngs.map((i) => `${i.sizes} ${i.purpose ?? "any"}`)).toEqual(expect.arrayContaining(["192x192 any", "512x512 any", "512x512 maskable"]));
    for (const i of pngs) {
      const png = read(`public${i.src}`);
      expect(png.subarray(1, 4).toString()).toBe("PNG");
      expect(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`).toBe(i.sizes);
    }
  });

  it("is called MyFinances on the home screen, on Android and on iPhone", () => {
    expect([manifest.name, manifest.short_name]).toEqual(["MyFinances", "MyFinances"]);
    expect(read("index.html").toString()).toContain('<meta name="apple-mobile-web-app-title" content="MyFinances">');
  });

  it("asks for the manifest with the visitor's cookies, or Umbrel's login page answers instead of it", () => {
    expect(read("index.html").toString()).toContain('<link rel="manifest" href="/manifest.webmanifest" crossorigin="use-credentials">');
  });
});
