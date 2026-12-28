import { expect, test } from 'bun:test';
import { readTaskTools } from './read-task-tools.ts';
import { buildMockTasksOptions } from './test-utils/build-mock-tasks-options.ts';

test('it refuses a list that holds a tool that changes any task, so no task gives itself more', () => {
  const options = buildMockTasksOptions({
    listTools: () => [
      { name: 'tasks_change', operation: 'tasks.change', broughtBy: null, canRun: true },
    ],
  });

  expect(() => readTaskTools({ options })).toThrow('tasks_change');
});

test.each(['tasks.list', 'tasks.create', 'tasks.stop', 'tasks.questions'])(
  'it lets a task be given %s',
  (operation) => {
    const tool = { name: operation.replace('.', '_'), operation, broughtBy: null, canRun: true };
    const options = buildMockTasksOptions({ listTools: () => [tool] });

    expect(readTaskTools({ options })).toStrictEqual([tool]);
  },
);
