import { listRegionContents } from '../state/pick-region-content.ts';
import type { ScreensRead } from '../types.ts';

// Every placement of the instance, those that a later one covers too.
export async function readShownIDs(
  tx: ScreensRead,
  instanceID: string,
): Promise<readonly string[]> {
  const rows = await tx.db.selectFrom('screens_regions').select('contents').execute();

  return rows
    .flatMap((row) => listRegionContents(row, tx.nowMs))
    .filter((content) => content.instanceID === instanceID)
    .map((content) => content.shownID);
}
