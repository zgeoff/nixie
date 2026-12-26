import { gridPayload } from '../events/constants.ts';
import { listRegionContents } from '../state/list-region-contents.ts';
import { pickRegionName } from '../state/pick-region-name.ts';
import { readWords } from '../state/read-words.ts';
import type { ScreensRead } from '../types.ts';

export interface Placement {
  readonly screenID: string;

  // the name of the region
  readonly region: string;
  readonly shownID: string;
}

// Every placement of the instance, those that a later one covers too. A screen whose grid was forgotten
// shows none.
export async function readPlacements(
  tx: ScreensRead,
  instanceID: string,
): Promise<readonly Placement[]> {
  const rows = await tx.db
    .selectFrom('screens_regions')
    .innerJoin('screens_screens', 'screens_screens.screen_id', 'screens_regions.screen_id')
    .select([
      'screens_regions.screen_id',
      'screens_regions.region_id',
      'screens_regions.contents',
      'screens_screens.layout_event_id',
    ])
    .execute();

  const placements: Placement[] = [];

  for (const row of rows) {
    const held = listRegionContents(row, tx.nowMs).filter((one) => one.instanceID === instanceID);
    const grid = held.length === 0 ? null : await readWords(tx, gridPayload, row.layout_event_id);
    const region = pickRegionName(grid, row.region_id);

    if (region !== null) {
      placements.push(
        ...held.map((one) => ({ screenID: row.screen_id, region, shownID: one.shownID })),
      );
    }
  }

  return placements;
}
