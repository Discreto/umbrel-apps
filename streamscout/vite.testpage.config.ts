import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

// The same UI as one self-contained HTML file, for the test page (scripts/build-test-page.js wraps it
// with the in-browser backend). Everything, the font and icon included, is inlined.
export default defineConfig({
  root: "web",
  plugins: [react(), tailwindcss(), viteSingleFile()],
  resolve: { alias: { "@": fileURLToPath(new URL("./web/src", import.meta.url)) } },
  publicDir: false,
  build: { outDir: "../dist/test-page-build", emptyOutDir: true, assetsInlineLimit: 100_000_000, chunkSizeWarningLimit: 5000 },
});
