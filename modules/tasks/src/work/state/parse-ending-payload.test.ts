import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { parseEndingPayload } from './parse-ending-payload.ts';

test('it reads what was stored, and drops a field it does not know', () => {
  expect(parseEndingPayload({ reason: 'The peas are in.', stale: true })).toStrictEqual({
    reason: 'The peas are in.',
  });
});

test.each([
  [{}, 'reason'],
  [{ reason: null }, 'reason'],
  [null, 'content'],
])('it refuses %o, and names the kind and the field', (payload, field) => {
  expect(() => parseEndingPayload(payload)).toThrowWithMessage(
    UnreadableEventError,
    `tasks.ending has no usable ${field}`,
  );
});
