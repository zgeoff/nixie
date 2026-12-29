import { z } from 'zod';
import type { ScreensTables } from '../types.ts';

const content = z.object({
  shownID: z.string(),
  instanceID: z.string(),

  endsAtMs: z.int().nullable(),
  waitsMs: z.int().positive().optional(),

  // the action that placed it, and its place in the log
  actionID: z.string(),
  seq: z.int(),
});

const contents = z.array(content);

export type RegionContent = z.infer<typeof content>;

export type RegionRow = Pick<ScreensTables['screens_regions'], 'contents'>;

// What a region shows, then each thing that shows again once those before it have ended.
export function listRegionContents(row: RegionRow, nowMs: number): readonly RegionContent[] {
  return contents
    .parse(JSON.parse(row.contents))
    .filter((one) => one.endsAtMs === null || one.endsAtMs > nowMs);
}
