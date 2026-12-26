import { expect, test } from 'bun:test';
import { findSession } from './find-session.ts';

test.each([
  {
    title: 'the session that asked',
    cause: [
      { type: 'threads.thread', id: 'thread-1' },
      { type: 'devices.session', id: 'phone' },
    ],
    approvedBy: null,
    expected: 'phone',
  },
  {
    title: 'the session that approved it',
    cause: [{ type: 'devices.session', id: 'phone' }],
    approvedBy: [{ type: 'devices.session', id: 'laptop' }],
    expected: 'laptop',
  },
  {
    title: 'no session when none approved it',
    cause: [{ type: 'devices.session', id: 'phone' }],
    approvedBy: [],
    expected: null,
  },
  {
    title: 'no session when none asked',
    cause: [{ type: 'threads.thread', id: 'thread-1' }],
    approvedBy: null,
    expected: null,
  },
])('it gives a sign-in to $title', (row) => {
  expect(findSession(row, 'devices.session')).toBe(row.expected);
});
