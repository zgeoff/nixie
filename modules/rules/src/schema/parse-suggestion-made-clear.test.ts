import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { parseSuggestionMadeClear } from './parse-suggestion-made-clear.ts';

test("it reads today's shape, and drops a field it does not know", () => {
  const clear = parseSuggestionMadeClear({ answerIDs: ['a-1'], stale: true });

  expect(clear).toStrictEqual({ answerIDs: ['a-1'] });
});

test.each([
  [{}, 'answerIDs'],
  [{ answerIDs: 'a-1' }, 'answerIDs'],
])('it refuses %o, and names the kind and the field', (clear, field) => {
  expect(() => parseSuggestionMadeClear(clear)).toThrowWithMessage(
    UnreadableEventError,
    `rules.suggestion-made has no usable ${field}`,
  );
});
