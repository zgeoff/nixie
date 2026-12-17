import { expect, test } from 'bun:test';
import { pickTaskTools } from './pick-task-tools.ts';

test('it gives a start that names no tools every tool a task may hold', () => {
  expect(pickTaskTools(undefined, ['notes_write', 'notes_list'])).toStrictEqual({
    kind: 'tools',
    tools: ['notes_write', 'notes_list'],
  });
});

test('it gives a start the tools it names, once each, in the order a task may hold them', () => {
  expect(
    pickTaskTools(['notes_list', 'notes_write', 'notes_list'], ['notes_write', 'notes_list']),
  ).toStrictEqual({ kind: 'tools', tools: ['notes_write', 'notes_list'] });
});

test('it refuses a start that names a tool a task may not hold, and lists the ones it may', () => {
  expect(pickTaskTools(['notes_write', 'mail_send'], ['notes_write', 'notes_list'])).toStrictEqual({
    kind: 'unknown-tools',
    unknown: ['mail_send'],
    available: ['notes_write', 'notes_list'],
  });
});

test('it gives a start that names no tool at all no tools', () => {
  expect(pickTaskTools([], ['notes_write'])).toStrictEqual({ kind: 'tools', tools: [] });
});
