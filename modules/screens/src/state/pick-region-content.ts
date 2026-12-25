import { listRegionContents } from './list-region-contents.ts';
import type { RegionContent, RegionRow } from './list-region-contents.ts';

// What a region shows at a time, or null for a blank one.
export function pickRegionContent(row: RegionRow, nowMs: number): RegionContent | null {
  return listRegionContents(row, nowMs)[0] ?? null;
}
