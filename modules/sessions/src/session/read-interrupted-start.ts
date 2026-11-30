import { readRecords } from '@heynixie/log/records';
import type { RecordKind } from '@heynixie/log/records';
import type { TasksContext } from '@heynixie/tasks/task';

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
  const interrupt = await readFirstStepRecord(context, query, 'task.step_interrupted');

  if (interrupt === null) {
    return null;
  }

  return readFirstStepRecord(context, query, 'task.step_started');
}

const pageSize = 100;

async function readFirstStepRecord(
  context: Pick<TasksContext, 'log'>,
  query: InterruptedStartQuery,
  kind: RecordKind,
): Promise<number | null> {
  let afterSequence = 0;

  for (;;) {
    const page = await readRecords(context.log, {
      afterSequence,
      thread: query.taskID,
      kinds: [kind],
      order: 'oldest',
      limit: pageSize,
    });

    const found = page.find((entry) => entry.record.payload['stepKey'] === query.stepKey);

    if (found !== undefined) {
      return found.record.sequence;
    }

    const last = page.at(-1);

    if (last === undefined || page.length < pageSize) {
      return null;
    }

    afterSequence = last.record.sequence;
  }
}
