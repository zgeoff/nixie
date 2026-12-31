import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { parseWaitSetPayload } from './parse-wait-set-payload.ts';

test('it reads what the wait asks for whole, and drops a field beside it', () => {
  const payload = parseWaitSetPayload({ match: { at: '09:00', byDay: null }, stale: true });

  expect(payload).toStrictEqual({ match: { at: '09:00', byDay: null }, note: null });
});

test('it keeps a key that a copy would lose', () => {
  const stored: unknown = JSON.parse('{"match":{"__proto__":{"text":"mint"},"at":"1"}}');

  expect(JSON.stringify(parseWaitSetPayload(stored).match)).toBe(
    '{"__proto__":{"text":"mint"},"at":"1"}',
  );
});

test('it reads a missing match as null, which the trigger then refuses', () => {
  expect(parseWaitSetPayload({})).toStrictEqual({ match: null, note: null });
});

test('it refuses a payload that is no object, and names the kind', () => {
  expect(() => parseWaitSetPayload('north')).toThrowWithMessage(
    UnreadableEventError,
    'threads.wait-set has no usable content',
  );
});
