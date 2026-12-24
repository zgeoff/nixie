import { expect, test } from 'bun:test';
import { formatRecordKind } from './format-record-kind.ts';

test.each([
  ['memory.item', 'a memory'],
  ['tasks.task', 'a task'],
  ['reminders.reminder', 'a reminder'],
  ['garden.bed', 'a record'],
  ['constructor', 'a record'],
])('it names a %s as %s', (type, expected) => {
  expect(formatRecordKind(type)).toBe(expected);
});
