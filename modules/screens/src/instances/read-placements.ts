import { listRegionContents } from '../state/list-region-contents.ts';
import type { ScreensRead } from '../types.ts';

interface Placement {
  readonly screenID: string;
  readonly shownID: string;
}

// Every placement of the instance, those that a later one covers too.
export async function readPlacements(
  tx: ScreensRead,
  instanceID: string,
): Promise<readonly Placement[]> {
  const rows = await tx.db
    .selectFrom('screens_regions')
    .select(['screen_id', 'contents'])
    .execute();

  return rows.flatMap((row) =>
    listRegionContents(row, tx.nowMs)
      .filter((content) => content.instanceID === instanceID)
      .map((content) => ({ screenID: row.screen_id, shownID: content.shownID })),
  );
}
