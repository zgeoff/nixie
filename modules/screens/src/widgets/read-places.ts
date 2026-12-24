import { readSavedLayouts } from '../layout/read-saved-layouts.ts';
import { readScreenName } from '../operations/read-screen-name.ts';
import { pickRegionContent } from '../state/pick-region-content.ts';
import { readScreenRow } from '../state/read-screen-row.ts';
import type { ScreensParts, ScreensRead } from '../types.ts';

export interface Place {
  readonly instanceID: string;
  readonly screenID: string;

  // where, in words, such as on the screen Hallway tablet
  readonly words: string;
}

// Where instances show or wait to show again: on a screen, under something that will end, or in a saved
// layout.
export async function readPlaces(
  tx: ScreensRead,
  parts: Pick<ScreensParts, 'options'>,
): Promise<readonly Place[]> {
  const regions = await tx.db.selectFrom('screens_regions').selectAll().execute();
  const layouts = await readSavedLayouts(tx);

  const readName = async (screenID: string): Promise<string> => {
    const row = await readScreenRow(tx, { screenID });

    return row === null ? '' : readScreenName(tx, parts.options, row.session_id);
  };

  const places: Place[] = [];

  for (const region of regions) {
    const words = `on the screen ${await readName(region.screen_id)}`;
    const content = pickRegionContent(region, tx.nowMs);
    const covered = content?.endsAtMs === null ? null : region.previous_instance_id;
    const ids = [content?.instanceID ?? null, covered].filter((id) => id !== null);

    places.push(...ids.map((instanceID) => ({ instanceID, screenID: region.screen_id, words })));
  }

  for (const layout of layouts) {
    const words = `in the saved layout ${layout.name} of ${await readName(layout.screenID)}`;
    const ids = layout.instances.flatMap((entry) => entry.instanceID ?? []);

    places.push(...ids.map((instanceID) => ({ instanceID, screenID: layout.screenID, words })));
  }

  return places;
}
