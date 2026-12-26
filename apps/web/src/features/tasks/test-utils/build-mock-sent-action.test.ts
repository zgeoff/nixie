import { expect, test } from 'bun:test';
import { buildMockActionRecord } from '../../../system/test-utils/build-mock-action-record.ts';
import { buildMockSentAction } from './build-mock-sent-action.ts';

test('it gives a message that waits for the next start of a task, with each field you set', () => {
  expect(buildMockSentAction({ id: 'ferns', atMs: 5 }, 'Fern watch')).toStrictEqual({
    ...buildMockActionRecord(),
    id: 'ferns',
    operation: 'tasks.message',
    cause: [{ type: 'threads.thread', id: 'conversation' }],
    atMs: 5,
    summary: { sentence: 'Message a task', fields: [{ label: 'Task', value: 'Fern watch' }] },
    sources: [{ type: 'tasks.task', id: 'task-ferns' }],
  });
});
