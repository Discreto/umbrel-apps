/** The planned trips kept on this device (Settings → Without internet). */
import { ApiError } from "./api";
import { keptFor, replaceKept } from "./saved";
import { slimTrip, type SlimTrip } from "./slim-trip";
import { getTrip, listTrips, type TripItem } from "./trips";

export interface SavedTrip { trip: SlimTrip; items: TripItem[] }

/** Reads every planned trip again and puts them in the place of the saved ones, if this person keeps them here. */
export async function renewTrips(user: string): Promise<void> {
  if ((await keptFor()) !== user) return;
  const all: { id: string; data: SavedTrip }[] = [];
  for (const { id } of await listTrips("upcoming")) {
    try { all.push({ id, data: slimTrip(await getTrip(id)) }); }
    catch (e) { if (!(e instanceof ApiError && e.status === 404)) throw e; } // deleted or merged meanwhile
  }
  await replaceKept(user, all);
}
