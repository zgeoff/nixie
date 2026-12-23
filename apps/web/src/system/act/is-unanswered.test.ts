import { expect, test } from 'bun:test';
import { ORPCError } from '@orpc/client';
import { isUnanswered } from './is-unanswered.ts';

test.each([
  { name: 'a lost connection', error: new TypeError('Failed to fetch'), expected: true },
  { name: 'a stopping nixie', error: new ORPCError('STOPPED'), expected: true },
  { name: 'an ended session', error: new ORPCError('UNAUTHORIZED'), expected: false },
  { name: 'a reused ID', error: new ORPCError('CLIENT_ACTION_ID_REUSED'), expected: false },
])('it reads $name as unanswered: $expected', (row) => {
  expect(isUnanswered(row.error)).toBe(row.expected);
});
