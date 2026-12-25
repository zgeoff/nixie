import type { LiveView } from '../live/types.ts';
import type { ScreensParts, ScreensRead } from '../types.ts';
import { readPlacements } from './read-placements.ts';

// The pages of an instance that are open now, on every screen.
export async function readOpenViews(
  tx: ScreensRead,
  parts: Pick<ScreensParts, 'live'>,
  instanceID: string,
): Promise<readonly LiveView[]> {
  const placements = await readPlacements(tx, instanceID);

  return placements.flatMap((placed) => parts.live.listViews(placed.shownID, tx.nowMs));
}
