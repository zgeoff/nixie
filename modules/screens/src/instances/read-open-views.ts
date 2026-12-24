import type { LiveView } from '../live/types.ts';
import type { ScreensParts, ScreensRead } from '../types.ts';
import { readShownIDs } from './read-shown-ids.ts';

// The pages of an instance that are open now, on every screen.
export async function readOpenViews(
  tx: ScreensRead,
  parts: Pick<ScreensParts, 'live'>,
  instanceID: string,
): Promise<readonly LiveView[]> {
  const shownIDs = await readShownIDs(tx, instanceID);

  return shownIDs.flatMap((shownID) => parts.live.listViews(shownID, tx.nowMs));
}
