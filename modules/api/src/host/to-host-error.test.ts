import { expect, test } from 'bun:test';
import { ORPCError } from '@orpc/server';
import { toHostError } from './to-host-error';

test('it builds the declared error for the code a memory store error carries', () => {
  const error = Object.assign(new Error('the item has moved past version 1'), {
    code: 'STALE_VERSION',
  });

  const built = toHostError(error, {
    STALE_VERSION: (options) => new ORPCError('STALE_VERSION', options),
  });

  expect(built).toMatchObject({
    code: 'STALE_VERSION',
    message: 'the item has moved past version 1',
    cause: error,
  });
});

test('it builds an internal server error with the reason of an error whose code the contract does not declare', () => {
  const error = Object.assign(new Error('the change is closed'), { code: 'CHANGE_CLOSED' });

  expect(toHostError(error, {})).toMatchObject({
    code: 'INTERNAL_SERVER_ERROR',
    message: 'the change is closed',
    cause: error,
  });
});

test('it builds an internal server error with the text of a thrown value that is not an error', () => {
  expect(toHostError('the database is locked', {})).toMatchObject({
    code: 'INTERNAL_SERVER_ERROR',
    message: 'the database is locked',
  });
});

test('it builds an internal server error with its default message for an error with an empty one', () => {
  const error = Object.assign(new Error('the reset failed'), { message: '' });

  expect(toHostError(error, {})).toMatchObject({
    code: 'INTERNAL_SERVER_ERROR',
    message: 'Internal Server Error',
  });
});
