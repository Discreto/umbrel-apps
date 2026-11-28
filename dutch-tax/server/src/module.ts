/** Server side of the Dutch Tax Helper module: mount the router in the host's Hono app. */
import { createApp, type AppOptions } from "./app";
import { hostStore, memoryStorage, type HostStorage } from "./kv";

export interface TaxRouterOptions extends Omit<AppOptions, "store" | "basePath"> {
  /** Where the module keeps its data, provided by the host. */
  storage: HostStorage;
}
/** host.route("/api/tax", createTaxRouter({ storage })) */
export const createTaxRouter = ({ storage, ...rest }: TaxRouterOptions) => createApp({ ...rest, store: hostStore(storage), basePath: "" });
export { hostStore, memoryStorage, type HostStorage };
export { STORAGE_SQL } from "./sql";
