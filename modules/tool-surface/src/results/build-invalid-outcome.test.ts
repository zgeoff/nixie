import { expect, test } from 'bun:test';
import { buildInvalidOutcome } from './build-invalid-outcome.ts';

test('it is an error that copies no words and names no action', () => {
  expect(buildInvalidOutcome('Give a query.')).toStrictEqual({
    kind: 'invalid',
    text: 'Give a query.',
    isError: true,
    sources: [],
    isPrivate: false,
  });
});
