interface TimedTask {
  readonly name: string | null;
  readonly state: string;
  readonly nextAtMs: number | null;
  readonly createdAtMs: number;
}

interface TaskMove {
  readonly dueAtMs: number;
  readonly skipMs: number;
}

export function pickTaskMove(
  tasks: readonly TimedTask[],
  name: string,
  nowMs: number,
): TaskMove | null {
  // A task that still works hears its next time only once it is done.
  const [task] = tasks
    .filter((one) => one.name === name && one.state !== 'running' && one.nextAtMs !== null)
    .toSorted((one, other) => other.createdAtMs - one.createdAtMs);

  const dueAtMs = task?.nextAtMs ?? null;

  return dueAtMs === null ? null : { dueAtMs, skipMs: Math.max(0, dueAtMs - nowMs) };
}
