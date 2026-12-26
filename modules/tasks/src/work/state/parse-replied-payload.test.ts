import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { parseRepliedPayload } from './parse-replied-payload.ts';

test('it reads what was stored, and drops a field it does not know', () => {
  expect(parseRepliedPayload({ text: 'Sown.', stale: true })).toStrictEqual({ text: 'Sown.' });
});

test.each([
  [{}, 'text'],
  [{ text: ['Sown.'] }, 'text'],
  [null, 'content'],
])('it refuses %o, and names the kind and the field', (payload, field) => {
  expect(() => parseRepliedPayload(payload)).toThrowWithMessage(
    UnreadableEventError,
    `tasks.replied has no usable ${field}`,
  );
});
