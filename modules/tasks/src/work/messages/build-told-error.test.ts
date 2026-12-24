import { expect, test } from 'bun:test';
import { buildToldError } from './build-told-error.ts';

test('it tells the last error with all that the error quotes', () => {
  const sources = [{ type: 'garden.gate', id: 'gate-1' }];

  expect(
    buildToldError({ text: 'It failed.', lastError: { text: 'the shed is full', sources } }),
  ).toStrictEqual({ lastError: 'the shed is full', copies: sources });
});

test.each([
  ['a turn that left no reason', null],
  ['a failure with no error left', { text: 'It failed.', lastError: null }],
])('it tells no error and copies nothing for %s', (_title, failure) => {
  expect(buildToldError(failure)).toStrictEqual({ lastError: null, copies: [] });
});
