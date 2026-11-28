/// <reference types="vite/client" />
interface ImportMetaEnv { readonly VITE_PREVIEW?: string }
declare module "sql.js/dist/sql-wasm-browser.js" { import init from "sql.js"; export default init; }
declare module "*?b64" { const base64: string; export default base64; }
