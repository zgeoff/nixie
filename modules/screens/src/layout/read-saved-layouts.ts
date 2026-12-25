import { z } from 'zod';
import { layoutSavedClear, layoutSavedPayload } from '../events/constants.ts';
import type { GridPayload } from '../events/constants.ts';
import { readWords } from '../state/read-words.ts';
import type { ScreensRead } from '../types.ts';

export interface SavedLayout {
  readonly layoutID: string;
  readonly screenID: string;
  readonly name: string;
  readonly savedAtMs: number;
  readonly grid: GridPayload;

  // the instance in each region, or null for one that was blank
  readonly instances: readonly { readonly regionID: string; readonly instanceID: string | null }[];
}

const kept = layoutSavedClear.shape.regions;
const storedInstances = z.string().transform((text) => kept.parse(JSON.parse(text)));

// Every saved layout, or those of one screen, oldest first.
export async function readSavedLayouts(
  tx: ScreensRead,
  screenID?: string,
): Promise<readonly SavedLayout[]> {
  const query = tx.db.selectFrom('screens_layouts').selectAll().orderBy('saved_at_ms');

  const rows = await (
    screenID === undefined ? query : query.where('screen_id', '=', screenID)
  ).execute();

  const layouts: SavedLayout[] = [];

  for (const row of rows) {
    const words = await readWords(tx, layoutSavedPayload, row.event_id);

    if (words !== null) {
      layouts.push({
        ...words,
        layoutID: row.layout_id,
        screenID: row.screen_id,
        savedAtMs: row.saved_at_ms,
        instances: storedInstances.parse(row.instances),
      });
    }
  }

  return layouts;
}
