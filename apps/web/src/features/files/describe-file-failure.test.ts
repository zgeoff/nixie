import { expect, test } from 'bun:test';
import { describeFileFailure } from './describe-file-failure.ts';

test.each([
  [
    'an open refused because no file is left to open',
    {
      kind: 'refused',
      result: { kind: 'refused', actionID: 'action-1', refusal: { kind: 'no-file' } },
    },
    'Forgotten',
  ],
  [
    'an open a rule denied',
    { kind: 'refused', result: { kind: 'denied', actionID: 'action-1' } },
    'Unavailable',
  ],
  ['a file whose bytes nixie no longer holds', { kind: 'missing' }, 'Unavailable'],
  ['a dropped connection', new Error('the network dropped'), 'Unavailable'],
] as const)('it describes %s', (_case, failure, expected) => {
  expect(describeFileFailure(failure)).toBe(expected);
});
