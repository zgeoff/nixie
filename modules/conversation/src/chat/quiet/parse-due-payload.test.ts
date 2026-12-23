import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { parseDuePayload } from './parse-due-payload.ts';

test('it reads what the wait asks for, and drops a field it does not know', () => {
  const due = parseDuePayload({
    waitID: 'w-1',
    match: { from: '01:00', to: '05:00', quietMinutes: 30, byDay: ['sun'], stale: true },
    stale: true,
  });

  expect(due).toStrictEqual({
    waitID: 'w-1',
    match: { from: '01:00', to: '05:00', quietMinutes: 30, byDay: ['sun'] },
  });
});

test.each([
  [{ match: { from: '01:00', to: '05:00', quietMinutes: 30 } }, 'waitID'],
  [{ waitID: 'w-1', match: { from: '01:00', to: '05:00' } }, 'match.quietMinutes'],
])('it refuses %o, and names the field', (payload, field) => {
  expect(() => parseDuePayload(payload)).toThrowWithMessage(
    UnreadableEventError,
    `timers.set has no usable ${field}`,
  );
});
