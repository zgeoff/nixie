import { expect, test } from 'bun:test';
import { setReminderInput } from './set-reminder-input.ts';

test('it accepts text and a due time', () => {
  expect(
    setReminderInput.safeParse({ text: 'Water the ferns', dueAtMs: 1_800_000_000_000 }),
  ).toStrictEqual({
    success: true,
    data: { text: 'Water the ferns', dueAtMs: 1_800_000_000_000 },
  });
});

test('it accepts long text, since the contract sets no length limit', () => {
  const text = 'Pack '.repeat(1000);

  expect(setReminderInput.safeParse({ text, dueAtMs: 1_800_000_000_000 })).toStrictEqual({
    success: true,
    data: { text, dueAtMs: 1_800_000_000_000 },
  });
});

test.each([0, -1])('it accepts the due time %d, so set can refuse it as in-the-past', (dueAtMs) => {
  expect(setReminderInput.safeParse({ text: 'Stretch', dueAtMs })).toStrictEqual({
    success: true,
    data: { text: 'Stretch', dueAtMs },
  });
});

test.each(['repeat', 'recurrence', 'rrule', 'every', 'interval', 'schedule'])(
  'it refuses the recurrence field %s',
  (field) => {
    const parsed = setReminderInput.safeParse({
      text: 'Stretch',
      dueAtMs: 1_800_000_000_000,
      [field]: 'daily',
    });

    expect(parsed.error?.issues).toMatchObject([
      {
        path: [],
        message: `a reminder comes once; drop ${field}, and for something that repeats, use a tool that takes a when`,
      },
    ]);
  },
);

test.each([
  [
    'an unknown field',
    { text: 'Stretch', dueAtMs: 1, colour: 'red' },
    [],
    'remove colour; set takes only text and dueAtMs',
  ],
  [
    'blank text',
    { text: '   ', dueAtMs: 1 },
    ['text'],
    'set text to the words the reminder should say',
  ],
  ['missing text', { dueAtMs: 1 }, ['text'], 'set text to the words the reminder should say'],
  [
    'numeric text',
    { text: 7, dueAtMs: 1 },
    ['text'],
    'set text to the words the reminder should say',
  ],
])('it refuses %s with its own words', (_name, input, path, message) => {
  expect(setReminderInput.safeParse(input).error?.issues).toMatchObject([{ path, message }]);
});

test.each([
  ['a non-object', 'Stretch', []],
  ['null', null, []],
  ['an array', [], []],
  ['missing text', { dueAtMs: 1 }, ['text']],
  ['a fractional due time', { text: 'Stretch', dueAtMs: 1.5 }, ['dueAtMs']],
  ['a string due time', { text: 'Stretch', dueAtMs: '2026-12-16' }, ['dueAtMs']],
])('it refuses %s at the field it names', (_name, input, path) => {
  expect(setReminderInput.safeParse(input).error?.issues).toMatchObject([{ path }]);
});
