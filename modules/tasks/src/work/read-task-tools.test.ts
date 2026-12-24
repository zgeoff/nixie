import { expect, test } from 'bun:test';
import { readTaskTools } from './read-task-tools.ts';
import { buildMockTasksOptions } from './test-utils/build-mock-tasks-options.ts';

test('it refuses a list that holds a tool that makes tasks, so no task creates a task', () => {
  const options = buildMockTasksOptions({
    listTools: () => [
      { name: 'tasks_create', operation: 'tasks.create', broughtBy: null, canRun: true },
    ],
  });

  expect(() => readTaskTools({ options })).toThrow('tasks_create');
});

test('it lets a task be given the list of tasks', () => {
  const tool = { name: 'tasks_list', operation: 'tasks.list', broughtBy: null, canRun: true };
  const options = buildMockTasksOptions({ listTools: () => [tool] });

  expect(readTaskTools({ options })).toStrictEqual([tool]);
});
