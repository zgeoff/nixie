import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { parseSuggestionEndedClear } from './parse-suggestion-ended-clear.ts';

test("it reads today's shape, and drops a field it does not know", () => {
  const clear = parseSuggestionEndedClear({ ended: 'expired', endedAtMs: 9, stale: true });

  expect(clear).toStrictEqual({ ended: 'expired', endedAtMs: 9 });
});

test.each([
  [{ ended: 'burned', endedAtMs: 9 }, 'ended'],
  [{ ended: 'expired' }, 'endedAtMs'],
])('it refuses %o, and names the kind and the field', (clear, field) => {
  expect(() => parseSuggestionEndedClear(clear)).toThrowWithMessage(
    UnreadableEventError,
    `rules.suggestion-ended has no usable ${field}`,
  );
});
