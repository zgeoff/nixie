import type { StepResult } from '@heynixie/tasks/task';
import type { ReachedLimit } from './build-reached-limit';

// A step whose turn ran has worked. The dollar limit the meter read wins over a limit the step's own
// result names, such as the loop step's request limit, which stays when the dollars are under.
export function buildWorkedRun(
  run: StepResult['run'],
  dollars: ReachedLimit | null,
): NonNullable<StepResult['run']> {
  return {
    ...run,
    activity: 'worked',
    ...(dollars === null ? {} : { limit: dollars }),
  };
}
