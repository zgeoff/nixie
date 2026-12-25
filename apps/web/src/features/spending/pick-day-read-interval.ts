import type { SpendingRead } from './types.ts';

const SHORTEST_READ_MS = 15_000;

export interface LastRead {
  readonly data: Pick<SpendingRead, 'dayEndsInMs'> | undefined;
  readonly status: 'pending' | 'error' | 'success';
}

// How long after the last read the page reads again: just after the day ends in your zone, because no
// event tells of midnight. After a read that failed, the next one comes soon.
export function pickDayReadInterval(last: LastRead): number | false {
  if (last.data === undefined) {
    return false;
  }

  return last.status === 'error'
    ? SHORTEST_READ_MS
    : Math.max(SHORTEST_READ_MS, last.data.dayEndsInMs + 1000);
}
