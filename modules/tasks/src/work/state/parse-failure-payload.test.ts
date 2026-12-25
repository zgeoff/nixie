import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { parseFailurePayload } from './parse-failure-payload.ts';

test('it reads why a run failed, and drops a field it does not know', () => {
  expect(parseFailurePayload({ text: 'It stopped.', lastError: null, stale: 1 })).toStrictEqual({
    text: 'It stopped.',
    lastError: null,
  });
});

test('it refuses a failure with no text, and names the field', () => {
  expect(() => parseFailurePayload({ lastError: null })).toThrowWithMessage(
    UnreadableEventError,
    'tasks.run-ended has no usable text',
  );
});
