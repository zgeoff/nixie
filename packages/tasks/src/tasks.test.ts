import { expect, test } from 'bun:test';
import { TASK_TOOL_SPECS } from './task-tool-specs.ts';
import { tasks } from './tasks.ts';

test('it refuses a tool list that lets a task start or steer a task', () => {
  expect(() =>
    tasks({
      dispatchFor: () => () => Promise.resolve({ kind: 'stopped' }),
      deliver: () => ({ kind: 'accepted', receipt: 'message-1' }),
      eraseTranscript: () => {
        // nothing to erase
      },
      tools: TASK_TOOL_SPECS,
      timers: { at: () => ({ kind: 'set' }), cancel: () => ({ kind: 'cancelled' }) },
      ownerZone: 'Australia/Sydney',
      readLastOwnerMessageAtMs: () => null,
    }),
  ).toThrowWithMessage(RangeError, /tasks_start, tasks_list, tasks_stop/u);
});
