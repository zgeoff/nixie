import type { RecordInput } from '@heynixie/log/records';
import type { TasksContext } from '@heynixie/tasks/task';
import type { ActionRow } from '../types';

// The record of an action whose attempt left no result and that a feature settles itself: it is
// done, because the money may have left and the feature keeps what it needs to tell
export function buildUnconfirmedRecord(
  context: Pick<TasksContext, 'definitions'>,
  action: Pick<ActionRow, 'action_id' | 'task_id' | 'tool' | 'attempt_count'>,
): RecordInput {
  return {
    kind: 'action.outcome',
    definitions: context.definitions(),
    thread: action.task_id,
    payload: {
      actionID: action.action_id,
      tool: action.tool,
      status: 'done',
      attempt: action.attempt_count,
      reason: null,
    },
    erasable: {},
  };
}
