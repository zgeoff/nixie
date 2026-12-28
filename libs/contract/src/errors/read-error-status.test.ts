import { expect, test } from 'bun:test';
import { ORPCError } from '@orpc/client';
import { readErrorStatus } from './read-error-status.ts';

test.each([null, {}, { status: '431' }, { status: 399 }, { status: 431.5 }, { status: 600 }])(
  'it leaves the status unknown for invalid response data %j',
  (data) => {
    const error = new ORPCError('MALFORMED_ORPC_ERROR_RESPONSE', { data });

    expect(readErrorStatus(error)).toBeUndefined();
  },
);

test('it ignores a status in the data of an unrelated error', () => {
  const error = new ORPCError('UNKNOWN', { data: { status: 431 } });

  expect(readErrorStatus(error)).toBeUndefined();
});
