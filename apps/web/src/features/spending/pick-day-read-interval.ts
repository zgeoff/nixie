import type { SpendingRead } from './types.ts';

const SHORTEST_READ_MS = 15_000;

export interface LastRead {
  readonly data: Pick<SpendingRead, 'dayEndsAtMs'> | undefined;

  // When the figures last came, and when a read last failed. 0 for never.
  readonly dataUpdatedAt: number;
  readonly errorUpdatedAt: number;
}

// How long after the last read the page reads again: just after the day ends in your zone, because no
// event tells of midnight. While this browser's clock is ahead of nixie's, or a read failed, the next
// one comes soon.
export function pickDayReadInterval(last: LastRead): number | false {
  if (last.data === undefined) {
    return false;
  }

  const readAtMs = Math.max(last.dataUpdatedAt, last.errorUpdatedAt);

  return Math.max(SHORTEST_READ_MS, last.data.dayEndsAtMs - readAtMs + 1000);
}
