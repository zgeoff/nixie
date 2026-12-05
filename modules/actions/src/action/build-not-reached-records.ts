import type { RecordInput } from '@heynixie/log/records';
import type { TasksContext } from '@heynixie/tasks/task';
import type { ActionRow } from '../types';

// The record of an action whose attempt never reached its provider: it fails, as an attempt that
// the provider refused does, so its charge goes back
export function buildNotReachedRecords(
  context: Pick<TasksContext, 'definitions'>,
  action: Pick<ActionRow, 'action_id' | 'task_id' | 'tool' | 'attempt_count'>,
): RecordInput[] {
  return [
    {
      kind: 'action.outcome',
      definitions: context.definitions(),
      thread: action.task_id,
      payload: {
        actionID: action.action_id,
        tool: action.tool,
        status: 'failed',
        attempt: action.attempt_count,
        reason: 'attempt_without_result',
      },
      erasable: {},
    },
  ];
}
