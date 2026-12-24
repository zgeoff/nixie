import { match } from 'ts-pattern';
import type { CoveredItem, NoticeLevel, PushState } from '../types.ts';

export interface ToldNotice {
  readonly level: NoticeLevel;
  readonly covers: readonly CoveredItem[];
  readonly pushes: readonly PushState[];
}

// The items that the last notice told you of. A held push leaves the ones it brought new again: a
// silent notice for the browser that was held, and an alert only when it reached no other.
export function pickCovered(notice: ToldNotice | null): readonly CoveredItem[] {
  if (notice === null) {
    return [];
  }

  const isHeld = notice.pushes.includes('held');

  const isMissed = match(notice.level)
    .with('silent', () => isHeld)
    .with(
      'alert',
      () => isHeld && !notice.pushes.some((state) => state === 'sent' || state === 'asked'),
    )
    .exhaustive();

  return isMissed ? notice.covers.filter((item) => !item.isNew) : notice.covers;
}
