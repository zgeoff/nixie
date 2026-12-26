import { expect, test } from 'bun:test';
import { parseActionCommand } from './parse-action-command.ts';

test.each([
  ['pause', [], { operation: 'kernel.pause', input: {} }],
  ['resume', [], { operation: 'kernel.resume', input: {} }],
  ['recovery', [], { operation: 'threads.read-restored', input: {} }],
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
  ['task-interrupt', ['bean-task'], { operation: 'tasks.read', input: { taskID: 'bean-task' } }],
  ['task-stop', ['bean-task'], { operation: 'tasks.stop', input: { taskID: 'bean-task' } }],
] as const)('it reads %s %j', (command, args, action) => {
  expect(parseActionCommand(command, args)).toStrictEqual(action);
});

test.each([
  ['pause', ['bean-task']],
  ['resume', ['--all']],
  ['task-pause', []],
  ['task-resume', ['']],
  ['task-interrupt', []],
  ['task-interrupt', ['bean-task', 'pea-task']],
  ['task-stop', []],
  ['task-stop', ['--help']],
  ['task-stop', ['bean-task', 'pea-task']],
] as const)('it reads %s %j as a usage mistake', (command, args) => {
  expect(parseActionCommand(command, args)).toBeNull();
});
