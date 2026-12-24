import { z } from 'zod';
import type { ScreensTables } from '../types.ts';

const content = z.object({
  shownID: z.string(),
  instanceID: z.string(),

  // null for one that stays
  endsAtMs: z.int().nullable(),

  // the action that placed it, and its place in the log
  actionID: z.string(),
  seq: z.int(),
});

const contents = z.array(content);

export type RegionContent = z.infer<typeof content>;

type RegionRow = Pick<ScreensTables['screens_regions'], 'contents'>;

// What a region shows at a time, or null for a blank one.
export function pickRegionContent(row: RegionRow, nowMs: number): RegionContent | null {
  return listRegionContents(row, nowMs)[0] ?? null;
}

// What a region shows, then each thing that shows again once those before it have ended.
export function listRegionContents(row: RegionRow, nowMs: number): readonly RegionContent[] {
  return contents
    .parse(JSON.parse(row.contents))
    .filter((one) => one.endsAtMs === null || one.endsAtMs > nowMs);
}

export function formatContents(placed: readonly RegionContent[]): string {
  return JSON.stringify(placed);
}
