import { isRecord } from '@zgeoff/std';
import type { ConversionOutcome, PlannedTask } from './types';

interface HeldFacts extends Pick<PlannedTask, 'trigger' | 'isOngoing' | 'isOff'> {
  readonly lostHolds: readonly string[];
}

// What the report says of a task that arrives paused, because v1 had it turned off or because v2 can't
// hold it to all that v1 held it to.
export function formatHeldDetail(
  outcome: ConversionOutcome,
  task: HeldFacts,
  nowMs: number,
): string {
  const reason = [
    ...(task.isOff ? ['it was turned off in v1'] : []),
    ...(task.lostHolds.length > 0 ? [`v2 can't hold it to ${task.lostHolds.join(' or to ')}`] : []),
  ].join(', and ');

  if (outcome.taskID === null) {
    return `${outcome.detail}; ${reason}`;
  }

  const advice =
    task.lostHolds.length > 0
      ? 'Check on its page what it may do, then resume it there'
      : 'To turn it on, resume it on its page';

  const paused = `${outcome.detail} and paused, because ${reason}. ${advice}`;

  // A one-off that is still paused at its only time ends, so the report gives the time.
  const at = isRecord(task.trigger) ? task.trigger['at'] : undefined;

  if (typeof at !== 'string' || task.isOngoing) {
    return paused;
  }

  return Date.parse(at) <= nowMs
    ? `${outcome.detail}, but ${reason}, so it arrives paused. Its only time, ${at}, has passed, so it ends without running. Create it again to run it`
    : `${paused} before ${at}, its only time, or it ends without running`;
}
