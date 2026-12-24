import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { parseMandateEndedClear } from './parse-mandate-ended-clear.ts';

test("it reads today's shape, and drops a field it does not know", () => {
  const clear = parseMandateEndedClear({ ended: 'early', stale: true });

  expect(clear).toStrictEqual({ ended: 'early' });
});

test.each([
  [{}, 'ended'],
  [{ ended: 'burned' }, 'ended'],
])('it refuses %o, and names the kind and the field', (clear, field) => {
  expect(() => parseMandateEndedClear(clear)).toThrowWithMessage(
    UnreadableEventError,
    `rules.mandate-ended has no usable ${field}`,
  );
});
