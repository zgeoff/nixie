import { expect, test } from 'bun:test';
import { ORPCError } from '@orpc/client';
import type { SessionFailure } from './pick-session-failure.ts';
import { pickSessionFailure } from './pick-session-failure.ts';

test.each<[string, SessionFailure]>([
  ['UNAUTHORIZED', 'signed-out'],
  ['SESSION_LOCKED', 'locked'],
  ['STOPPED', 'stopped'],
  ['INTERNAL_SERVER_ERROR', 'failed'],
  ['NOT_FOUND', 'failed'],
])('it reads the API answer %s as %s', (code, expected) => {
  expect(pickSessionFailure(new ORPCError(code))).toBe(expected);
});

test('it reads a call that never reached nixie as unreachable', () => {
  expect(pickSessionFailure(new TypeError('Failed to fetch'))).toBe('unreachable');
});
