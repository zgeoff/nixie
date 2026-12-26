import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { parseFiredClear } from './parse-fired-clear.ts';

test.each([
  { passed: null },
  {
    passed: {
      topic: 'garden',
      key: 'garden/a1',
      dueAtMs: 1000,
      cameAtMs: 90_000,
      missed: 2,
      reason: null,
    },
  },
  {
    passed: {
      topic: 'garden',
      key: 'garden/a1',
      dueAtMs: 1000,
      cameAtMs: null,
      missed: 2,
      reason: 'outside-hours',
    },
  },
])('it reads %j, and drops a field it does not know', (clear) => {
  const read: unknown = parseFiredClear({ ...clear, stale: true });

  expect(read).toStrictEqual(clear);
});

test.each([
  [{}, 'passed'],
  [
    {
      passed: {
        topic: 'garden',
        key: 'garden/a1',
        dueAtMs: 1000,
        cameAtMs: null,
        missed: 2,
        reason: 'asleep',
      },
    },
    'passed.reason',
  ],
])('it refuses %j, and names the field', (clear, field) => {
  expect(() => parseFiredClear(clear)).toThrowWithMessage(
    UnreadableEventError,
    `timers.fired has no usable ${field}`,
  );
});
