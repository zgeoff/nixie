import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { parseAnswerClear } from './parse-answer-clear.ts';

test("it reads today's shape, and drops a field it does not know", () => {
  const clear = parseAnswerClear({ choice: 'approve', answeredAtMs: 9, stale: true });

  expect(clear).toStrictEqual({ choice: 'approve', answeredAtMs: 9 });
});

test.each([
  [{ choice: 'maybe', answeredAtMs: 9 }, 'choice'],
  [{ choice: 'approve' }, 'answeredAtMs'],
])('it refuses %o, and names the kind and the field', (clear, field) => {
  expect(() => parseAnswerClear(clear)).toThrowWithMessage(
    UnreadableEventError,
    `rules.answer-kept has no usable ${field}`,
  );
});
