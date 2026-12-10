/**
 * Prints an app's token, for running AI Queue outside Umbrel (on Umbrel each package computes its own):
 *   docker compose exec web node server/dist/token.js mycollections
 * The token is shown once here; give it to that app as AI_QUEUE_TOKEN.
 */
import { tokenFor } from "./auth.js";
import { loadConfig } from "./config.js";

const app = process.argv[2] ?? "";
try {
  process.stdout.write(`${tokenFor(loadConfig().clientKey, app)}\n`);
} catch (e) {
  process.stderr.write(`${(e as Error).message}\nUsage: node server/dist/token.js <app id>\n`);
  process.exit(1);
}
