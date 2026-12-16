import { expect, test } from 'bun:test';
import { pickTaskGrant } from './pick-task-grant.ts';

test.each<[string, readonly string[], readonly string[]]>([
  ['no tools', [], []],
  ['its own tools', ['reminders.set', 'memory.recall'], ['memory.recall', 'reminders.set']],
  [
    'nothing outside the assistant grant',
    ['reminders.set', 'conversation.forget'],
    ['reminders.set'],
  ],
  ['no operation it was not given', ['time.now'], ['time.now']],
])('it gives a task %s', (_name, operations, grant) => {
  expect<readonly string[]>(pickTaskGrant(operations).toSorted()).toStrictEqual(grant);
});
