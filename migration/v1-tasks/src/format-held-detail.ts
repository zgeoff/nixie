import { isRecord } from '@zgeoff/std';
import type { ConversionOutcome, PlannedTask } from './types';

// What the report says of a task that the import can't hold to all that v1 held it to.
export function formatHeldDetail(
  outcome: ConversionOutcome,
  task: Pick<PlannedTask, 'lostHolds' | 'trigger' | 'isOngoing'>,
  nowMs: number,
): string {
  const lost = `v2 can't hold it yet to ${task.lostHolds.join(' or ')}`;

  if (outcome.taskID === null) {
    return `${outcome.detail}; ${lost}`;
  }

  const paused = `${outcome.detail} and paused, because ${lost}. Check on its page what it may do, then resume it there`;

  // A one-off that is still paused at its only time ends, so the report gives the time.
  const at = isRecord(task.trigger) ? task.trigger['at'] : undefined;

  if (typeof at !== 'string' || task.isOngoing) {
    return paused;
  }

  return Date.parse(at) <= nowMs
    ? `${outcome.detail}, but ${lost}, so it arrives paused. Its only time, ${at}, has passed, so it ends without running. Create it again to run it`
    : `${paused} before ${at}, its only time, or it ends without running`;
}
