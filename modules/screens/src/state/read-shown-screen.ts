import { gridPayload, idlePayload, pictureKeptPayload, shownPayload } from '../events/constants.ts';
import type { Block, GridPayload, GridRegion } from '../events/constants.ts';
import type { ScreensRead } from '../types.ts';
import { listRegionContents } from './list-region-contents.ts';
import type { RegionContent } from './list-region-contents.ts';
import { readInstances } from './read-instances.ts';
import type { Instance } from './read-instances.ts';
import type { ScreenRow } from './read-screen-row.ts';
import { readWords } from './read-words.ts';

export interface RegionPage extends RegionContent {
  readonly instance: Instance;

  // what shows again once the page has ended, the next one first
  readonly covered: readonly RegionContent[];
}

export interface ShownRegion extends GridRegion {
  readonly page: RegionPage | null;
}

interface ShownLayout extends Pick<GridPayload, 'columns' | 'rows'> {
  readonly regions: readonly ShownRegion[];
}

type PictureBlock = Extract<Block, { readonly kind: 'picture' }>;

// A picture with the file that it was copied from, and whether it counts as a photo.
export type ShownBlock =
  | Exclude<Block, PictureBlock>
  | (PictureBlock & { readonly originalID: string; readonly isPhoto: boolean });

export interface ShownScreen {
  readonly row: ScreenRow;
  readonly show: {
    readonly shownID: string;
    readonly block: ShownBlock;
    readonly endsAtMs: number | null;
  } | null;
  readonly layout: ShownLayout | null;
  readonly idle: { readonly shownID: string; readonly blocks: readonly ShownBlock[] } | null;

  // when something on it ends by itself next, or null
  readonly nextEndAtMs: number | null;
}

// Everything a screen shows at a time, the parts that something else covers too. A show or a grid whose
// words were forgotten is gone.
export async function readShownScreen(
  tx: ScreensRead,
  row: ScreenRow,
  nowMs: number,
): Promise<ShownScreen> {
  const hasShowEnded = row.show_ends_at_ms !== null && row.show_ends_at_ms <= nowMs;
  const shown = hasShowEnded ? null : await readWords(tx, shownPayload, row.show_event_id);
  const shownBlocks = shown === null ? [] : [shown.block];

  const [show = null] = await readBlocks(tx, shownBlocks);
  const idle = await readWords(tx, idlePayload, row.idle_event_id);
  const layout = await readLayout(tx, row, nowMs);

  const ends = [
    ...(show === null ? [] : [row.show_ends_at_ms]),
    ...(layout?.regions ?? []).map((region) => region.page?.endsAtMs ?? null),
  ].filter((endsAtMs) => endsAtMs !== null);

  return {
    row,
    show:
      show === null || row.show_event_id === null
        ? null
        : { shownID: row.show_event_id, block: show, endsAtMs: row.show_ends_at_ms },
    layout,
    idle:
      idle === null || row.idle_event_id === null
        ? null
        : { shownID: row.idle_event_id, blocks: await readBlocks(tx, idle.blocks) },
    nextEndAtMs: ends.length === 0 ? null : Math.min(...ends),
  };
}

// The blocks whose pictures were not forgotten.
async function readBlocks(
  tx: ScreensRead,
  blocks: readonly Block[],
): Promise<readonly ShownBlock[]> {
  const kept: ShownBlock[] = [];

  for (const block of blocks) {
    if (block.kind === 'markdown') {
      kept.push(block);
      continue;
    }

    const words = await readWords(tx, pictureKeptPayload, block.keptID);

    if (words !== null) {
      kept.push({ ...block, ...words });
    }
  }

  return kept;
}

async function readLayout(
  tx: ScreensRead,
  row: ScreenRow,
  nowMs: number,
): Promise<ShownLayout | null> {
  const grid = await readWords(tx, gridPayload, row.layout_event_id);

  if (grid === null) {
    return null;
  }

  const rows = await tx.db
    .selectFrom('screens_regions')
    .selectAll()
    .where('screen_id', '=', row.screen_id)
    .execute();

  const contents = new Map(
    rows.map((region) => [region.region_id, listRegionContents(region, nowMs)]),
  );

  const instances = await readInstances(tx, {
    instanceIDs: [...contents.values()].flatMap(([content]) => content?.instanceID ?? []),
  });

  const regions: ShownRegion[] = [];

  for (const region of grid.regions) {
    const [content, ...covered] = contents.get(region.regionID) ?? [];
    const instance = instances.find((entry) => entry.instanceID === content?.instanceID);

    const page =
      content === undefined || instance === undefined ? null : { ...content, instance, covered };

    regions.push({ ...region, page });
  }

  return { columns: grid.columns, rows: grid.rows, regions };
}
