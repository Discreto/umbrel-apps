/** Builds the single-file preview page (../../preview/dutch-tax-preview.html): the whole app, with
 *  the real API (server/src/app.ts) running inside the browser and data kept in localStorage. */
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

export default defineConfig({
  plugins: [react(), tailwindcss(), viteSingleFile()],
  define: { "import.meta.env.VITE_PREVIEW": JSON.stringify("1") },
  resolve: { alias: { "@tax/shared": fileURLToPath(new URL("../shared/src/index.ts", import.meta.url)), "@": fileURLToPath(new URL("./src", import.meta.url)) }, dedupe: ["react", "react-dom"] },
  publicDir: false,
  esbuild: { charset: "ascii" },
  build: { outDir: "../../preview", emptyOutDir: false, assetsInlineLimit: 100_000_000, chunkSizeWarningLimit: 5000, rollupOptions: { input: "preview.html" } },
});
