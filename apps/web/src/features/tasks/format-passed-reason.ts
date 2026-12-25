import { match } from 'ts-pattern';
import { formatLateness } from './format-lateness.ts';
import type { PassedTime } from './types.ts';

// Why a time of a task went by, or how late it came. A trigger may give a reason of its own, which
// shows as it is.
export function formatPassedReason(passed: PassedTime): string {
  const why = match(passed.reason)
    .with(null, () => formatLate(passed))
    .with('held', () => 'skipped, because the task was paused or at a limit')
    .with('working', () => 'skipped, because its last start was still at work')
    .with('too-late', () => 'skipped, because it was too late to start')
    .with('catch-up-off', () => 'skipped, because its schedule makes up no missed time')
    .with('outside-hours', () => 'skipped, because its hours were over')
    .otherwise((reason) => `skipped: ${reason}`);

  if (passed.missed === 0) {
    return why;
  }

  return `${why}, with ${passed.missed} earlier ${passed.missed === 1 ? 'time' : 'times'}`;
}

function formatLate(passed: PassedTime): string {
  return passed.cameAtMs === null
    ? 'came late'
    : `came ${formatLateness(passed.cameAtMs - passed.dueAtMs)} late`;
}
