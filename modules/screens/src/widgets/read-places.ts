import { readSavedLayouts } from '../layout/read-saved-layouts.ts';
import { readScreenName } from '../operations/read-screen-name.ts';
import { listRegionContents } from '../state/list-region-contents.ts';
import { readScreenRow } from '../state/read-screen-row.ts';
import type { ScreensParts, ScreensRead } from '../types.ts';

export interface Place {
  readonly kind: 'screen' | 'layout';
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
    const screenID = region.screen_id;
    const words = `on the screen ${await readName(screenID)}`;
    const ids = listRegionContents(region, tx.nowMs).map((content) => content.instanceID);

    places.push(
      ...ids.map((instanceID) => ({ kind: 'screen' as const, instanceID, screenID, words })),
    );
  }

  for (const layout of layouts) {
    const screenID = layout.screenID;
    const words = `in the saved layout ${layout.name} of ${await readName(screenID)}`;

    // One whose minutes ran out never comes back, so nothing waits for it.
    const ids = layout.instances
      .filter((entry) => entry.endsAtMs === null || entry.endsAtMs > tx.nowMs)
      .flatMap((entry) => entry.instanceID ?? []);

    places.push(
      ...ids.map((instanceID) => ({ kind: 'layout' as const, instanceID, screenID, words })),
    );
  }

  return places;
}
