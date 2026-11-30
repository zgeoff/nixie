import type { LogRecord } from '@heynixie/log/records';
import { readRecords } from '@heynixie/log/records';
import type { TasksContext } from '@heynixie/tasks/task';

export function readCurrentInbox(
  context: Pick<TasksContext, 'log'>,
  inbox: readonly LogRecord[],
): Promise<readonly LogRecord[]> {
  return Promise.all(
    inbox.map(async (record) => {
      const [entry] = await readRecords(context.log, {
        afterSequence: record.sequence - 1,
        limit: 1,
      });

      return entry?.record.sequence === record.sequence ? entry.record : record;
    }),
  );
}
