interface TimedTask {
  readonly name: string | null;
  readonly nextAtMs: number | null;
  readonly createdAtMs: number;
}

interface TaskMove {
  readonly dueAtMs: number;
  readonly skipMs: number;
}

// How far past the task's time the clock lands. A time that comes much later than it was due can pass
// without starting the task.
const PAST_DUE_MS = 1000;

// How far to move the clock so that the next time of the newest task with the name comes, or null
// when no task with the name waits for a time.
export function pickTaskMove(
  tasks: readonly TimedTask[],
  name: string,
  nowMs: number,
): TaskMove | null {
  const [task] = tasks
    .filter((one) => one.name === name && one.nextAtMs !== null)
    .toSorted((one, other) => other.createdAtMs - one.createdAtMs);

  const dueAtMs = task?.nextAtMs ?? null;

  return dueAtMs === null ? null : { dueAtMs, skipMs: Math.max(0, dueAtMs + PAST_DUE_MS - nowMs) };
}
