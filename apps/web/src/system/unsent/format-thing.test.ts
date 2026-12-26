import { expect, test } from 'bun:test';
import { formatThing } from './format-thing.ts';

test('it names the conversation, and each other thing by its type and ID', () => {
  expect([formatThing(null), formatThing({ type: 'tasks.task', id: 'task-7' })]).toStrictEqual([
    'conversation',
    'tasks.task/task-7',
  ]);
});
