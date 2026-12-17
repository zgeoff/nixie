import { expect, test } from 'bun:test';
import { ORPCError } from '@orpc/client';
import { describeFileFailure } from './describe-file-failure.ts';

test.each([
  [
    'a read refused because the file is gone',
    new ORPCError('NOT_DONE', {
      data: { kind: 'refused', actionID: 'action-1', refusal: { kind: 'not-found' } },
    }),
    'Forgotten',
  ],
  [
    'a read refused because the file is damaged',
    new ORPCError('NOT_DONE', {
      data: {
        kind: 'refused',
        actionID: 'action-1',
        refusal: { kind: 'damaged', message: 'torn' },
      },
    }),
    'Unavailable',
  ],
  [
    'a read a rule denied',
    new ORPCError('NOT_DONE', { data: { kind: 'denied', actionID: 'action-1' } }),
    'Unavailable',
  ],
  ['a dropped connection', new Error('the network dropped'), 'Unavailable'],
])('it describes %s', (_case, error, expected) => {
  expect(describeFileFailure(error)).toBe(expected);
});
