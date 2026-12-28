import { collectListedTasks } from './collect-listed-tasks.ts';
import type { FollowedEvent } from './types.ts';

interface TimedTask {
  readonly taskID: string;
  readonly name: string | null;
  readonly state: string;
  readonly nextAtMs: number | null;
}

interface TaskMove {
  readonly dueAtMs: number;
  readonly skipMs: number;
}

export function pickTaskMove(
  tasks: readonly TimedTask[],
  name: string,
  nowMs: number,
  events: readonly FollowedEvent[],
): TaskMove | null {
  // A task that still works hears its next time only once it is done.
  const eligible = tasks.filter(
    (one) => one.name === name && one.state !== 'running' && one.nextAtMs !== null,
  );

  const [latest] = collectListedTasks(eligible, events);
  const task = eligible.find((one) => one.taskID === latest?.taskID);
  const dueAtMs = task?.nextAtMs ?? null;

  return dueAtMs === null ? null : { dueAtMs, skipMs: Math.max(0, dueAtMs - nowMs) };
}
