// Draws the PNG icons a phone needs to install an app (Android's "Install app", iPhone's "Add to Home Screen")
// from the app's own icon.svg, the same way for every app. Run after changing an icon, from the repository root:
//   node scripts/make-app-icons.mjs cvmatcher/web/public ai-queue/server/public
// Needs Playwright with Chromium on the machine (a drawing tool only, not a dependency of any app).
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
const { chromium } = createRequire(import.meta.url)("playwright");

/** How big the drawing is on a maskable icon: Android may cut away everything outside the middle 80%. */
const MASKABLE_SCALE = 0.7;
const ICONS = [
  { file: "icon-192.png", size: 192 },
  { file: "icon-512.png", size: 512 },
  { file: "icon-maskable-192.png", size: 192, fill: true, scale: MASKABLE_SCALE },
  { file: "icon-maskable-512.png", size: 512, fill: true, scale: MASKABLE_SCALE },
  { file: "apple-touch-icon.png", size: 180, fill: true, scale: 1 },
];

/** The icon with its rounded background square drawn edge to edge, and the drawing on it scaled around the middle. */
function filled(svg, scale) {
  const m = svg.match(/^([\s\S]*?<\/defs>\s*)<rect width="(\d+)" height="\2" rx="\d+" fill="url\(#g\)"\/>([\s\S]*)<\/svg>\s*$/);
  if (!m) throw new Error("icon.svg isn't in the usual shape: <defs>, then the rounded background square");
  const [, head, side, drawing] = m, off = (side * (1 - scale)) / 2;
  return `${head}<rect width="${side}" height="${side}" fill="url(#g)"/><g transform="translate(${off} ${off}) scale(${scale})">${drawing}</g></svg>`;
}

const dirs = process.argv.slice(2);
if (!dirs.length) { console.error("usage: node scripts/make-app-icons.mjs <folder with icon.svg>..."); process.exit(1); }
const browser = await chromium.launch();
const page = await browser.newPage();
for (const dir of dirs) {
  const svg = readFileSync(path.join(dir, "icon.svg"), "utf8");
  for (const { file, size, fill, scale } of ICONS) {
    const src = `data:image/svg+xml;base64,${Buffer.from(fill ? filled(svg, scale) : svg).toString("base64")}`;
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(`<style>*{margin:0}img{display:block;width:${size}px;height:${size}px}</style><img src="${src}">`);
    await page.locator("img").evaluate((img) => img.decode());
    writeFileSync(path.join(dir, file), await page.screenshot({ omitBackground: true }));
  }
  console.log(dir);
}
await browser.close();
