import { expect, test } from 'bun:test';
import { parseActionCommand } from './parse-action-command.ts';

test.each([
  ['pause', [], { operation: 'kernel.pause', input: {} }],
  ['resume', [], { operation: 'kernel.resume', input: {} }],
  ['recovery', [], { operation: 'threads.read-restored', input: {} }],
] as const)('it reads %s %j', (command, args, action) => {
  expect(parseActionCommand(command, args)).toStrictEqual(action);
});

test.each([
  ['pause', ['bean-task']],
  ['resume', ['--all']],
] as const)('it reads %s %j as a usage mistake', (command, args) => {
  expect(parseActionCommand(command, args)).toBeNull();
});
