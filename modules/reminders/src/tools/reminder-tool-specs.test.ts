import { expect, test } from 'bun:test';
import { REMINDER_TOOL_SPECS } from './reminder-tool-specs.ts';

test('it offers no tool that forgets, and gives each tool a unique name and a closed input', () => {
  const names = REMINDER_TOOL_SPECS.map((spec) => spec.name);

  expect({
    unique: new Set(names).size === names.length,
    closed: REMINDER_TOOL_SPECS.every((spec) => spec.inputSchema['additionalProperties'] === false),
    operations: REMINDER_TOOL_SPECS.map((spec) => spec.operation),
  }).toStrictEqual({
    unique: true,
    closed: true,
    operations: ['reminders.set', 'reminders.list', 'reminders.reschedule', 'reminders.cancel'],
  });
});

test('it names each listed reminder as a source of a list result', () => {
  const list = REMINDER_TOOL_SPECS.find((spec) => spec.operation === 'reminders.list');

  expect(
    list?.sources?.([
      { reminderID: 'reminder-a', text: 'Put the bins out' },
      { reminderID: 'reminder-b', text: 'Call the vet' },
    ]),
  ).toStrictEqual([
    { type: 'reminder', id: 'reminder-a' },
    { type: 'reminder', id: 'reminder-b' },
  ]);
});

test('it names the set reminder as the source of a set result, so its words in the call go with it', () => {
  const set = REMINDER_TOOL_SPECS.find((spec) => spec.operation === 'reminders.set');

  expect([
    set?.sources?.({ kind: 'set', reminderID: 'reminder-a', occurrenceID: 'due-a', dueAtMs: 5 }),
    set?.sources?.({ kind: 'in-the-past', nowMs: 9 }),
  ]).toStrictEqual([[{ type: 'reminder', id: 'reminder-a' }], []]);
});
