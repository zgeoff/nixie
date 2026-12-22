import { formatGap } from '../time/format-gap.ts';

// How long before a turn the model's last turn ended, and how long before it the owner last wrote.
export interface TurnGaps {
  readonly sinceTurnMs?: number;
  readonly sinceOwnerMs?: number;
}

// v1's attributes on the element that starts a turn.
export function formatTurnGaps(gaps: TurnGaps): string {
  return [
    ...(gaps.sinceTurnMs === undefined
      ? []
      : [` since-your-last-turn="${formatGap(gaps.sinceTurnMs)}"`]),
    ...(gaps.sinceOwnerMs === undefined
      ? []
      : [` since-owner-last-wrote="${formatGap(gaps.sinceOwnerMs)}"`]),
  ].join('');
}
