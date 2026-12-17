import { expect, test } from 'bun:test';
import { parseSetReminderInput } from './parse-set-reminder-input.ts';

test('it accepts text and a due time', () => {
  expect(
    parseSetReminderInput({ text: 'Water the ferns', dueAtMs: 1_800_000_000_000 }),
  ).toStrictEqual({
    kind: 'valid',
    input: { text: 'Water the ferns', dueAtMs: 1_800_000_000_000 },
  });
});

test('it accepts long text, since the contract sets no length limit', () => {
  const text = 'Pack '.repeat(1000);

  expect(parseSetReminderInput({ text, dueAtMs: 1_800_000_000_000 })).toStrictEqual({
    kind: 'valid',
    input: { text, dueAtMs: 1_800_000_000_000 },
  });
});

test.each([0, -1])('it accepts the due time %d, so set can answer in-the-past', (dueAtMs) => {
  expect(parseSetReminderInput({ text: 'Stretch', dueAtMs })).toStrictEqual({
    kind: 'valid',
    input: { text: 'Stretch', dueAtMs },
  });
});

test.each(['repeat', 'recurrence', 'rrule', 'every', 'interval', 'schedule'])(
  'it refuses the recurrence field %s',
  (field) => {
    expect(
      parseSetReminderInput({ text: 'Stretch', dueAtMs: 1_800_000_000_000, [field]: 'daily' }),
    ).toStrictEqual({
      kind: 'invalid',
      issue: `repeating reminders are not supported yet; drop ${field} and set a one-time reminder`,
    });
  },
);

test.each([
  ['a non-object', 'Stretch', 'send an object with text and dueAtMs'],
  ['null', null, 'send an object with text and dueAtMs'],
  ['an array', [], 'send an object with text and dueAtMs'],
  [
    'an unknown field',
    { text: 'Stretch', dueAtMs: 1, colour: 'red' },
    'remove colour; set takes only text and dueAtMs',
  ],
  ['blank text', { text: '   ', dueAtMs: 1 }, 'set text to the words the reminder should say'],
  ['missing text', { dueAtMs: 1 }, 'set text to the words the reminder should say'],
  [
    'a fractional due time',
    { text: 'Stretch', dueAtMs: 1.5 },
    'set dueAtMs to whole milliseconds since 1970-01-01T00:00Z',
  ],
  [
    'a string due time',
    { text: 'Stretch', dueAtMs: '2026-12-16' },
    'set dueAtMs to whole milliseconds since 1970-01-01T00:00Z',
  ],
])('it refuses %s', (_name, input, issue) => {
  expect(parseSetReminderInput(input)).toStrictEqual({ kind: 'invalid', issue });
});
