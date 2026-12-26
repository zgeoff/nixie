import { expect, test } from 'bun:test';
import { buildMockSentAction } from './build-mock-sent-action.ts';

test('it gives a message that waits for the next start of a task, with each field you set', () => {
  expect(buildMockSentAction({ id: 'ferns', atMs: 5 }, 'Fern watch')).toMatchObject({
    id: 'ferns',
    operation: 'tasks.message',
    atMs: 5,
    result: 'done',
    summary: { fields: [{ label: 'Task', value: 'Fern watch' }] },
    sources: [{ type: 'tasks.task', id: 'task-ferns' }],
  });
});
