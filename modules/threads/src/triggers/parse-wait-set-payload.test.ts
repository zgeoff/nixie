import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { parseWaitSetPayload } from './parse-wait-set-payload.ts';

test('it reads what the wait asks for whole, and drops a field beside it', () => {
  const payload = parseWaitSetPayload({ match: { at: '09:00', byDay: null }, stale: true });

  expect(payload).toStrictEqual({ match: { at: '09:00', byDay: null } });
});

test.each([
  [{}, 'match'],
  ['north', 'content'],
])('it refuses %o, and names the field', (payload, field) => {
  expect(() => parseWaitSetPayload(payload)).toThrowWithMessage(
    UnreadableEventError,
    `threads.wait-set has no usable ${field}`,
  );
});
