import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { parseWaitSetPayload } from './parse-wait-set-payload.ts';

test.each([
  ['what the wait asks for', { match: { at: '09:00', byDay: null }, stale: true }],
  ['a key that a copy would lose', JSON.parse('{"match":{"__proto__":{"text":"mint"},"at":"1"}}')],
])('it reads %s whole, and drops a field beside it', (_name, stored) => {
  expect(JSON.stringify(parseWaitSetPayload(stored))).toBe(JSON.stringify({ match: stored.match }));
});

test('it reads a missing match as null, which the trigger then refuses', () => {
  expect(parseWaitSetPayload({})).toStrictEqual({ match: null });
});

test('it refuses a payload that is no object, and names the kind', () => {
  expect(() => parseWaitSetPayload('north')).toThrowWithMessage(
    UnreadableEventError,
    'threads.wait-set has no usable content',
  );
});
