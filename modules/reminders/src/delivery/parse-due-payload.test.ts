import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { parseDuePayload } from './parse-due-payload.ts';

test('it reads which reminder came due, and drops a field it does not know', () => {
  const due = parseDuePayload({ reminderID: 'r-1', occurrenceID: 'o-1', stale: true });

  expect(due).toStrictEqual({ reminderID: 'r-1', occurrenceID: 'o-1' });
});

test.each([
  [{ occurrenceID: 'o-1' }, 'reminderID'],
  [{ reminderID: 'r-1', occurrenceID: 4 }, 'occurrenceID'],
])('it refuses %o, and names the field', (payload, field) => {
  expect(() => parseDuePayload(payload)).toThrowWithMessage(
    UnreadableEventError,
    `timers.set has no usable ${field}`,
  );
});
