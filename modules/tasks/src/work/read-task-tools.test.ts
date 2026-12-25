import { expect, test } from 'bun:test';
import { readTaskTools } from './read-task-tools.ts';

test('it refuses a list that holds a tool of tasks, so no task creates a task', () => {
  const nested = {
    name: 'tasks_create',
    operation: 'tasks.create',
    broughtBy: null,
    canRun: true,
  };

  const options = {
    listTools: () => [nested],
    renderSystem: () => Promise.resolve(''),
    time: { area: 'time', triggers: ['time.at', 'time.repeats'] },
    ownerName: 'your human',
    isOwner: () => false,
    findPrice: () => Promise.resolve(0),
    hasPrices: () => Promise.resolve(true),
    wakeLimit: 20,
    rules: null,
  };

  expect(() => readTaskTools({ options })).toThrow('tasks_create');
});
