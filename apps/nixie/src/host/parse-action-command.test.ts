import { expect, test } from 'bun:test';
import { parseActionCommand } from './parse-action-command.ts';

test.each([
  ['pause', [], { operation: 'kernel.pause', input: {} }],
  ['resume', [], { operation: 'kernel.resume', input: {} }],
  ['recovery', [], { operation: 'threads.read-restored', input: {} }],
  ['task-list', [], { operation: 'tasks.list', input: {} }],
  [
    'task-pause',
    ['bean-task'],
    { operation: 'kernel.pause', input: { only: { type: 'tasks.task', id: 'bean-task' } } },
  ],
  [
    'task-resume',
    ['bean-task'],
    { operation: 'kernel.resume', input: { only: { type: 'tasks.task', id: 'bean-task' } } },
  ],
  ['task-stop', ['bean-task'], { operation: 'tasks.stop', input: { taskID: 'bean-task' } }],
  [
    'task-raise',
    ['bean-task', '--turns', '40', '--dollars', '2.50'],
    { operation: 'tasks.raise-limits', input: { taskID: 'bean-task', turns: 40, dollars: 2.5 } },
  ],
  [
    'task-raise',
    ['--turns', '40', 'bean-task'],
    { operation: 'tasks.raise-limits', input: { taskID: 'bean-task', turns: 40 } },
  ],
] as const)('it reads %s %j', (command, args, action) => {
  expect(parseActionCommand(command, args)).toStrictEqual(action);
});

test.each([
  ['pause', ['bean-task']],
  ['resume', ['--all']],
  ['task-list', ['all']],
  ['task-pause', []],
  ['task-resume', ['']],
  ['task-stop', []],
  ['task-stop', ['--help']],
  ['task-stop', ['bean-task', 'pea-task']],
  ['task-raise', ['bean-task']],
  ['task-raise', ['--turns', '40']],
  ['task-raise', ['bean-task', '--turns', '0']],
  ['task-raise', ['bean-task', '--turns', '4e1']],
  ['task-raise', ['bean-task', '--dollars', '-2']],
  ['task-raise', ['bean-task', '--days', '2']],
] as const)('it reads %s %j as a usage mistake', (command, args) => {
  expect(parseActionCommand(command, args)).toBeNull();
});
