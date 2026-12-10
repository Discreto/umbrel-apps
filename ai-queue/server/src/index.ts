import { loadConfig } from "./config.js";
import { createAiQueueServer } from "./app.js";
import { log } from "./log.js";

let cfg;
try {
  cfg = loadConfig();
} catch (e) {
  // fail fast with a clear line instead of running half-configured [A02-4]
  process.stderr.write(`AI Queue can't start: ${(e as Error).message}\n`);
  process.exit(1);
}
const { server } = createAiQueueServer(cfg);
server.listen(cfg.port, () => log("started", { port: cfg.port }));
const stop = () => server.close(() => process.exit(0));
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
