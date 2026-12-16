import { pickNextFire } from './pick-next-fire.ts';
import type { NextFire, Trigger } from './types.ts';

export interface NextFiresQuery {
  readonly afterMs: number;

  // the IANA zone the trigger reads in
  readonly zone: string;
  readonly count: number;
}

// The next slots of a trigger after the watermark, oldest first. It stops early when the trigger
// has none left.
export function collectNextFires(
  jobID: string,
  trigger: Trigger,
  query: NextFiresQuery,
): NextFire[] {
  const fires: NextFire[] = [];
  let cursor = query.afterMs;

  while (fires.length < query.count) {
    const fire = pickNextFire(jobID, trigger, cursor, query.zone);

    if (fire === null || fire.scheduledFor <= cursor) {
      break;
    }

    fires.push(fire);

    cursor = fire.scheduledFor;
  }

  return fires;
}
