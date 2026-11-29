import { readRecords } from '@heynixie/log';
import type { TasksContext } from '@heynixie/tasks';

export interface InterruptedStartQuery {
  readonly taskID: string;
  readonly stepKey: string;
}

// The sequence at which the step's first attempt started, when an earlier attempt of the same step
// was interrupted, and null for a step that no restart interrupted.
export async function readInterruptedStart(
  context: Pick<TasksContext, 'log'>,
  query: InterruptedStartQuery,
): Promise<number | null> {
  const interrupts = await readRecords(context.log, {
    afterSequence: 0,
    thread: query.taskID,
    kinds: ['task.step_interrupted'],
    order: 'newest',
    limit: 5,
  });

  if (!interrupts.some((entry) => entry.record.payload['stepKey'] === query.stepKey)) {
    return null;
  }

  const starts = await readRecords(context.log, {
    afterSequence: 0,
    thread: query.taskID,
    kinds: ['task.step_started'],
    order: 'newest',
    limit: 10,
  });

  const sequences = starts
    .filter((entry) => entry.record.payload['stepKey'] === query.stepKey)
    .map((entry) => entry.record.sequence);

  return sequences.length === 0 ? null : Math.min(...sequences);
}
