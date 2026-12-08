import { expect, test } from 'bun:test';
import { MalformedResponseError, ORPCError, ResponseError } from '@orpc/client';
import { readErrorStatus } from './read-error-status';

test('it reads the status of the answer an error was decoded from', () => {
  const error = new ORPCError('NOT_READY', {
    cause: new ResponseError({ response: { status: 418, headers: {}, body: undefined } }),
  });

  expect(readErrorStatus(error)).toBe(418);
});

test('it reads the status of an answer that is no oRPC answer', () => {
  const error = new MalformedResponseError({
    response: { status: 403, headers: {}, body: 'the client header is missing' },
  });

  expect(readErrorStatus(error)).toBe(403);
});

test.each([
  ['NOT_READY', 409],
  ['FILE_FORGOTTEN', 410],
  ['INTERNAL_SERVER_ERROR', 500],
])('it reads %s with no answer of its own as %d', (code, status) => {
  expect(readErrorStatus(new ORPCError(code))).toBe(status);
});

test.each([
  ['an oRPC error whose code nixie does not declare', new ORPCError('WILTED')],
  ['an oRPC error whose code names an object member', new ORPCError('toString')],
  ['an error that is no oRPC error', new TypeError('fetch failed')],
  ['a value that is no error', 'fetch failed'],
])('it reads no status from %s', (_title, error) => {
  expect(readErrorStatus(error)).toBeUndefined();
});
