import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { parseKeptPayload } from './parse-kept-payload.ts';

test('it reads a kept message, with the zone it was written in', () => {
  expect(parseKeptPayload({ text: 'Try blue.', zone: 'Asia/Tokyo', stale: 1 })).toStrictEqual({
    text: 'Try blue.',
    zone: 'Asia/Tokyo',
  });
});

test('it refuses a kept message with no text, and names the field', () => {
  expect(() => parseKeptPayload({})).toThrowWithMessage(
    UnreadableEventError,
    'tasks.message-kept has no usable text',
  );
});
