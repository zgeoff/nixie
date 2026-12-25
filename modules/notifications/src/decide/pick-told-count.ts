import { match } from 'ts-pattern';
import type { PushState } from '../types.ts';

interface LastPush {
  readonly state: PushState;

  // The count that its notice decided to tell.
  readonly noticeCount: number;
}

// The count a browser was last told, also by a push that failed, so nixie never repeats one that a
// push service refuses. A push that was held or had nothing to say told it nothing.
export function pickToldCount(last: LastPush | null, shownCount: number | null): number | null {
  if (last === null) {
    return shownCount;
  }

  return match(last.state)
    .with('sent', 'held', 'nothing', () => shownCount)
    .with('asked', 'failed', 'gone', 'off', 'refused', () => last.noticeCount)
    .exhaustive();
}
