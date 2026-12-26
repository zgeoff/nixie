import type { ActionRecord } from '../../../system/activity/types.ts';
import { buildMockActionRecord } from '../../../system/test-utils/build-mock-action-record.ts';

// A message that the assistant sent from the conversation to the task of this name, which has a fresh
// start each time and reads it at the next one. The task's ID follows the action's.
export function buildMockSentAction(
  overrides: Partial<ActionRecord> = {},
  taskName = 'Water the ferns',
): ActionRecord {
  return buildMockActionRecord({
    operation: 'tasks.message',
    cause: [{ type: 'threads.thread', id: 'conversation' }],
    summary: { sentence: 'Message a task', fields: [{ label: 'Task', value: taskName }] },
    sources: [{ type: 'tasks.task', id: `task-${overrides.id ?? '1'}` }],
    ...overrides,
  });
}
