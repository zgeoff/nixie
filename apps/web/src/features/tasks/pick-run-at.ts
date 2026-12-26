import type { TaskRun } from './types.ts';

// The run that was open at the time, or null when none of these was.
export function pickRunAt<Run extends Pick<TaskRun, 'openedAtMs' | 'endedAtMs'>>(
  runs: readonly Run[],
  atMs: number,
): Run | null {
  return (
    runs.find(
      (run) => run.openedAtMs <= atMs && (run.endedAtMs === null || run.endedAtMs >= atMs),
    ) ?? null
  );
}
