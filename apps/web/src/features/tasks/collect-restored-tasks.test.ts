import { expect, test } from 'bun:test';
import { collectRestoredTasks } from './collect-restored-tasks.ts';

test('it lists each task that the restore cut once, and no other thread', () => {
  const thread = { kind: 'tasks.task', hasOpenRun: true, hasOpenStep: false, openActions: 1 };

  const cut = collectRestoredTasks(
    [
      { ...thread, threadID: 'conversation' },
      { ...thread, threadID: 'tasks/task-1/run-1' },
      { ...thread, threadID: 'tasks/task-1/run-2', hasOpenStep: true },
      { ...thread, threadID: 'tasks/task-2', openActions: 0 },
    ],
    [{ taskID: 'task-1', name: 'Water the ferns' }],
  );

  expect(cut).toStrictEqual([
    { taskID: 'task-1', name: 'Water the ferns', hasOpenStep: true, openActions: 2 },
    { taskID: 'task-2', name: 'A task', hasOpenStep: false, openActions: 0 },
  ]);
});
