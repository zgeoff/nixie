import type { ScreensTables } from '../types.ts';

type RegionRow = Omit<ScreensTables['screens_regions'], 'screen_id' | 'region_id' | 'place'>;

export interface RegionContent {
  readonly shownID: string;
  readonly instanceID: string;
  readonly endsAtMs: number | null;
  readonly actionID: string;
}

// What a region shows at a time, or null for a blank one. A placement that has ended gives way to the
// one that it covered, when it was asked to.
export function pickRegionContent(row: RegionRow, nowMs: number): RegionContent | null {
  const hasEnded = row.ends_at_ms !== null && row.ends_at_ms <= nowMs;

  const [shownID, instanceID, actionID] = hasEnded
    ? [row.previous_shown_id, row.previous_instance_id, row.previous_action_id]
    : [row.shown_id, row.instance_id, row.action_id];

  return shownID === null || instanceID === null || actionID === null
    ? null
    : { shownID, instanceID, actionID, endsAtMs: hasEnded ? null : row.ends_at_ms };
}
