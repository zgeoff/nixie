import { gridPayload } from '../events/constants.ts';
import type { GridPayload } from '../events/constants.ts';
import { readSavedLayouts } from '../layout/read-saved-layouts.ts';
import { readScreenName } from '../operations/read-screen-name.ts';
import { listRegionContents } from '../state/list-region-contents.ts';
import { readWords } from '../state/read-words.ts';
import type { ScreensParts, ScreensRead } from '../types.ts';

export interface Place {
  readonly instanceID: string;
  readonly screenID: string;

  // the name of the region
  readonly region: string;

  // the name of the saved layout, or null on the screen itself
  readonly layout: string | null;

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
  const screens = await readScreens(tx, parts);

  const places: Place[] = [];

  for (const row of regions) {
    const screenID = row.screen_id;
    const screen = screens.get(screenID);

    // None once the grid was forgotten, and then the screen shows nothing there.
    const region = pickRegionName(screen?.grid ?? null, row.region_id);

    if (screen !== undefined && region !== null) {
      const words = `on the screen ${screen.name}`;

      const ids = new Set(listRegionContents(row, tx.nowMs).map((content) => content.instanceID));

      for (const instanceID of ids) {
        places.push({ instanceID, screenID, region, layout: null, words });
      }
    }
  }

  for (const layout of layouts) {
    const screenID = layout.screenID;
    const words = `in the saved layout ${layout.name} of ${screens.get(screenID)?.name ?? ''}`;

    // One whose minutes ran out never comes back, so nothing waits for it.
    const kept = layout.instances.filter(
      (entry) => entry.endsAtMs === null || entry.endsAtMs > tx.nowMs,
    );

    for (const entry of kept) {
      const region = pickRegionName(layout.grid, entry.regionID);

      // What it covers comes back once it has ended.
      const waiting = entry.covered.filter(
        (covered) => covered.endsAtMs === null || covered.endsAtMs > tx.nowMs,
      );

      const ids = new Set([entry, ...waiting].flatMap((one) => one.instanceID ?? []));

      if (region !== null) {
        for (const instanceID of ids) {
          places.push({ instanceID, screenID, region, layout: layout.name, words });
        }
      }
    }
  }

  return places;
}

interface NamedScreen {
  readonly name: string;
  readonly grid: GridPayload | null;
}

async function readScreens(
  tx: ScreensRead,
  parts: Pick<ScreensParts, 'options'>,
): Promise<ReadonlyMap<string, NamedScreen>> {
  const rows = await tx.db.selectFrom('screens_screens').selectAll().execute();

  const screens = new Map<string, NamedScreen>();

  for (const row of rows) {
    const name = await readScreenName(tx, parts.options, row.session_id);
    const grid = await readWords(tx, gridPayload, row.layout_event_id);

    screens.set(row.screen_id, { name, grid });
  }

  return screens;
}

function pickRegionName(grid: GridPayload | null, regionID: string): string | null {
  return grid?.regions.find((region) => region.regionID === regionID)?.region ?? null;
}
