// Builds the module from the app's own source (one source of truth): dist/web.js and dist/server.js.
import { build } from "esbuild";
import { copyFileSync, mkdirSync, rmSync } from "node:fs";

const peers = ["react", "react-dom", "react/jsx-runtime", "lucide-react", "radix-ui", "sonner", "hono", "hono/*", "clsx", "tailwind-merge", "class-variance-authority"];
rmSync("dist", { recursive: true, force: true }); mkdirSync("dist");
const common = { bundle: true, format: "esm", target: "es2022", external: peers, legalComments: "none", logLevel: "info" };
await build({ ...common, entryPoints: { web: "../web/src/module/index.ts" }, outdir: "dist", platform: "browser", jsx: "automatic", tsconfig: "../web/tsconfig.json", loader: { ".svg": "dataurl" } });
await build({ ...common, entryPoints: { server: "../server/src/module.ts" }, outdir: "dist", platform: "neutral", tsconfig: "../server/tsconfig.json" });
copyFileSync("types/web.d.ts", "dist/web.d.ts");
copyFileSync("types/server.d.ts", "dist/server.d.ts");
