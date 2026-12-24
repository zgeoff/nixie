import { match } from 'ts-pattern';
import type { PassedTime } from './types.ts';

// Why a time of a task went by, or that it came late.
export function formatPassedReason(passed: Pick<PassedTime, 'missed' | 'reason'>): string {
  const why = match(passed.reason)
    .with(null, () => 'came late')
    .with('held', () => 'skipped, because the task was paused')
    .with('working', () => 'skipped, because its last start was still at work')
    .otherwise((reason) => `skipped: ${reason}`);

  if (passed.missed === 0) {
    return why;
  }

  return `${why}, with ${passed.missed} earlier ${passed.missed === 1 ? 'time' : 'times'}`;
}
