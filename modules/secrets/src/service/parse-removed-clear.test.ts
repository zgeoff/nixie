import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { parseRemovedClear } from './parse-removed-clear.ts';

test.each(['confirmed', 'refused', 'unknown', 'not-attempted'] as const)(
  'it reads a removal that ended as %s',
  (outcome) => {
    const clear = { ref: 'shed/token/1', outcome };

    expect(parseRemovedClear('secrets.removed', clear)).toStrictEqual(clear);
  },
);

test('it drops a field it does not know', () => {
  const clear = { ref: 'shed/token/1', outcome: 'confirmed', stale: true };

  expect(parseRemovedClear('secrets.removed', clear)).toStrictEqual({
    ref: 'shed/token/1',
    outcome: 'confirmed',
  });
});

test.each([
  [{ outcome: 'confirmed' }, 'ref'],
  [{ ref: 'shed/token/1', outcome: 'lent' }, 'outcome'],
  [{ ref: 'shed/token/1' }, 'outcome'],
])('it refuses %o, and names the kind and the field', (stored, field) => {
  expect(() => parseRemovedClear('secrets.removed', stored)).toThrowWithMessage(
    UnreadableEventError,
    `secrets.removed has no usable ${field}`,
  );
});
