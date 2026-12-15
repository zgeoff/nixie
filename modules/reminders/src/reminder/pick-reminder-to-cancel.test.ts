import { expect, test } from 'bun:test';
import { pickReminderToCancel } from './pick-reminder-to-cancel';

test.each([
  [null, { kind: 'not_found' }],
  [
    { reminderID: 'r1', shortID: 'abc', state: 'fired' },
    { kind: 'inactive', state: 'fired' },
  ],
  [
    { reminderID: 'r2', shortID: 'def', state: 'cancelled' },
    { kind: 'inactive', state: 'cancelled' },
  ],
  [
    { reminderID: 'r3', shortID: 'ghi', state: 'active' },
    { kind: 'active', reminder: { reminderID: 'r3', shortID: 'ghi', state: 'active' } },
  ],
] as const)('it checks whether the caller can cancel %p', (found, expected) => {
  expect(pickReminderToCancel(found)).toStrictEqual(expected);
});
