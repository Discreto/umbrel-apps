import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Report } from "../web/src/components/report.js";

const html = (text: string) => renderToStaticMarkup(createElement(Report, { text }));

describe("the AI report on the page (model output is untrusted)", () => {
  it("shows headings, bold, lists and http(s) links", () => {
    const h = html("## Sources\n- [Numista](https://en.numista.com/x) and **bold**\n- see https://colnect.com/en/pins here");
    expect(h).toContain("<h4");
    expect(h).toContain('<a href="https://en.numista.com/x" target="_blank" rel="noopener noreferrer nofollow"');
    expect(h).toContain("<strong");
    expect(h).toContain('href="https://colnect.com/en/pins"');
  });
  it("never makes a link of other schemes and never passes HTML through", () => {
    const h = html("[click](javascript:alert(1)) <img src=x onerror=alert(1)> [x](data:text/html,hi)");
    expect(h).not.toContain("<a");
    expect(h).not.toContain("<img");
    expect(h).toContain("&lt;img");
  });
  it("copes with a long hostile line quickly", () => {
    const t0 = Date.now();
    html("[".repeat(50_000) + "**".repeat(50_000) + "http://" + "a".repeat(50_000));
    expect(Date.now() - t0).toBeLessThan(2000);
  });
});
