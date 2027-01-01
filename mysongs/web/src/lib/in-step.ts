/** One full copy of everything in `list`: unchanged ones (same updatedAt) come from `had`, the others are fetched, a few at a
 *  time. Something deleted meanwhile (404) is left out; any other failure is thrown, so a half copy is never kept. */
export async function inStep<H extends { id: string; updatedAt: number }, T extends { updatedAt: number }>(list: H[], had: Map<string, T>, get: (x: H) => Promise<T>, atOnce = 6): Promise<T[]> {
  const out: (T | undefined)[] = new Array(list.length);
  let next = 0, failed = false;
  const work = async () => {
    while (next < list.length && !failed) {
      const i = next++, x = list[i]!, old = had.get(x.id);
      if (old?.updatedAt === x.updatedAt) { out[i] = old; continue; }
      try { out[i] = await get(x); } catch (e) { if ((e as { status?: number }).status !== 404) { failed = true; throw e; } }
    }
  };
  await Promise.all(Array.from({ length: atOnce }, work));
  return out.filter((x): x is T => x !== undefined);
}
