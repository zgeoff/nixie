import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { parseRepeatClear } from './parse-repeat-clear.ts';

test.each([
  ['timers.repeat-set', { topic: 'garden', afterMs: 1000 }],
  [
    'timers.repeat-armed',
    {
      afterMs: 1000,
      handledKey: 'garden/a1/2026-03-01T08:00',
      slotMs: 2000,
      timerKey: 'garden/a1/2026-03-02T08:00',
      zone: 'Europe/London',
      isPostponed: true,
    },
  ],
  [
    'timers.repeat-armed',
    {
      afterMs: 1000,
      handledKey: null,
      slotMs: null,
      timerKey: null,
      zone: null,
      isPostponed: false,
    },
  ],
])('it reads %s, and drops a field it does not know', (kind, clear) => {
  const event: unknown = parseRepeatClear(kind, { ...clear, reason: 'set' });

  expect(event).toStrictEqual({ kind, clear });
});

test('it reads timers.repeat-ended, which keeps nothing', () => {
  expect(parseRepeatClear('timers.repeat-ended', {})).toStrictEqual({
    kind: 'timers.repeat-ended',
  });
});

test.each([
  ['timers.repeat-set', { topic: 'garden' }, 'afterMs'],
  ['timers.repeat-armed', { afterMs: 1000 }, 'handledKey'],
  ['timers.repeat-armed', null, 'content'],
])('it refuses %s with %o, and names the field', (kind, clear, field) => {
  expect(() => parseRepeatClear(kind, clear)).toThrowWithMessage(
    UnreadableEventError,
    `${kind} has no usable ${field}`,
  );
});

test("it refuses a kind that is no repeat's event", () => {
  expect(() => parseRepeatClear('timers.set', {})).toThrow(
    "timers.set is not a repeat's event kind",
  );
});
