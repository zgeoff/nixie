import type { LogRecord } from '@heynixie/log/records';
import type { TasksContext } from '@heynixie/tasks/task';
import { writeSessionInvalidated } from '../session/write-session-invalidated';

export function seedSessionInvalidated(
  context: Pick<TasksContext, 'log' | 'definitions'>,
): Promise<LogRecord> {
  return writeSessionInvalidated(context, { itemID: 'item-seeded' });
}
