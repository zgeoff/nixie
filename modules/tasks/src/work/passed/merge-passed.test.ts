import { expect, test } from 'bun:test';
import { mergePassed } from './merge-passed.ts';

test('it shows a time that came late and was let go once, with when it was due and why', () => {
  const late = { taskID: 'task-1', dueAtMs: 100, cameAtMs: 160, missed: 1, reason: null };
  const other = { taskID: 'task-2', dueAtMs: 90, cameAtMs: 160, missed: 0, reason: null };

  const merged = mergePassed(
    [
      { task_id: 'task-1', at_ms: 160, reason: 'held' },
      { task_id: 'task-1', at_ms: 200, reason: 'working' },
    ],
    [late, other],
  );

  expect(merged).toStrictEqual([
    { taskID: 'task-1', dueAtMs: 200, cameAtMs: null, missed: 0, reason: 'working' },
    { taskID: 'task-1', dueAtMs: 100, cameAtMs: 160, missed: 1, reason: 'held' },
    other,
  ]);
});
