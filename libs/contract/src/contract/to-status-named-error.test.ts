import { expect, test } from 'bun:test';
import { MalformedResponseError, ORPCError } from '@orpc/client';
import { readErrorStatus } from './read-error-status';
import { toStatusNamedError } from './to-status-named-error';

test.each([
  [403, 'FORBIDDEN'],
  [404, 'NOT_FOUND'],
  [502, 'BAD_GATEWAY'],
  [418, 'MALFORMED_ORPC_ERROR_RESPONSE'],
])('it names a plain-text %d as an undefined %s that keeps the status', (status, code) => {
  const refusal = new MalformedResponseError({
    response: { status, headers: {}, body: 'the client header is missing' },
  });

  const named = toStatusNamedError(refusal);

  expect(named).toBeInstanceOf(ORPCError);
  expect(named).toMatchObject({ code, defined: false, cause: refusal });
  expect(readErrorStatus(named)).toBe(status);
});

test.each([
  [
    'an answer below 400 that is no oRPC answer',
    new MalformedResponseError({ response: { status: 302, headers: {}, body: undefined } }),
  ],
  ['an oRPC error', new ORPCError('NOT_READY')],
  ['a failed fetch', new TypeError('fetch failed')],
])('it passes %s through', (_title, error) => {
  expect(toStatusNamedError(error)).toBe(error);
});

test('it keeps the status and the headers of a plain-text refusal in its data', () => {
  const headers = { 'content-type': 'text/plain' };

  const refusal = new MalformedResponseError({
    response: { status: 403, headers, body: 'the client header is missing' },
  });

  expect(toStatusNamedError(refusal)).toMatchObject({ data: { status: 403, headers } });
});
