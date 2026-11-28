import tailwindcss from "@tailwindcss/vite";
/** Builds the single-file preview page (../../preview/my-finances-preview.html). */
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import { defineConfig, type Plugin } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

/** `import x from "file.wasm?b64"` → the file as a base64 string (the page can't fetch files). */
const base64Import = (): Plugin => ({
  name: "base64-import",
  enforce: "pre",
  async resolveId(id, importer) {
    if (!id.endsWith("?b64")) return null;
    const r = await this.resolve(id.slice(0, -4), importer, { skipSelf: true });
    return r ? `${r.id}?b64` : null;
  },
  load(id) {
    return id.endsWith("?b64") ? `export default ${JSON.stringify(readFileSync(id.slice(0, -4)).toString("base64"))};` : null;
  },
});

export default defineConfig({
  plugins: [base64Import(), react(), tailwindcss(), viteSingleFile()],
  define: { "import.meta.env.VITE_PREVIEW": JSON.stringify("1") },
  resolve: { alias: { "@finances/shared": fileURLToPath(new URL("../shared/src/index.ts", import.meta.url)), "@": fileURLToPath(new URL("./src", import.meta.url)) }, dedupe: ["react", "react-dom"] },
  publicDir: false,
  esbuild: { charset: "ascii" }, // escape non-ASCII (the artifact host rejects a raw U+FFFD)
  build: { outDir: "../../preview", emptyOutDir: false, assetsInlineLimit: 100_000_000, chunkSizeWarningLimit: 5000, rollupOptions: { input: "preview.html" } },
});
