import { expect, test } from 'bun:test';
import { findTaskID } from './find-task-id.ts';

test('it gives the first task of a cause, which is the one that acts', () => {
  expect(
    findTaskID([
      { type: 'tasks.run', id: 'run-1' },
      { type: 'tasks.task', id: 'child' },
      { type: 'tasks.task', id: 'starter' },
    ]),
  ).toBe('child');
});

test('it gives none for a cause with no task', () => {
  expect(findTaskID([{ type: 'threads.thread', id: 'main' }])).toBeUndefined();
});
