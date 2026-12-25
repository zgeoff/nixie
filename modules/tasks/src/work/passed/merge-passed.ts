import type { TaskPassed } from '../types.ts';

interface Skip {
  readonly task_id: string;
  readonly at_ms: number;
  readonly reason: string;
}

// The newest times first. A trigger counts a start that tasks let go as fired, so a time that came late
// and was let go is one line, with when it was due and why nothing started.
export function mergePassed(
  skips: readonly Skip[],
  times: readonly TaskPassed[],
): readonly TaskPassed[] {
  const isSame = (skip: Skip, time: TaskPassed): boolean =>
    time.reason === null && time.taskID === skip.task_id && time.cameAtMs === skip.at_ms;

  const merged = times.map((time) => {
    const skip = skips.find((one) => isSame(one, time));

    return skip === undefined ? time : { ...time, reason: skip.reason };
  });

  const alone = skips
    .filter((skip) => !times.some((time) => isSame(skip, time)))
    .map((skip) => ({
      taskID: skip.task_id,
      dueAtMs: skip.at_ms,
      cameAtMs: null,
      missed: 0,
      reason: skip.reason,
    }));

  return [...merged, ...alone].toSorted((left, right) => right.dueAtMs - left.dueAtMs);
}
