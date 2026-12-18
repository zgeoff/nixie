import { expect, test } from 'bun:test';
import { CREDENTIAL_STAND_IN } from '../constants.ts';
import { toOpenRouterRequest } from './to-openrouter-request.ts';

test('it puts the credential in a bearer header, and leaves the body alone', () => {
  const request = toOpenRouterRequest({ headers: { 'x-api-key': 'stand-in' }, body: '{"a":1}' });

  const headers = new Headers(request.headers);

  expect([headers.get('x-api-key'), headers.get('authorization'), request.body]).toStrictEqual([
    null,
    `Bearer ${CREDENTIAL_STAND_IN}`,
    '{"a":1}',
  ]);
});

test('it lets only the named endpoint answer', () => {
  const request = toOpenRouterRequest({ body: '{"a":1}' }, 'greenhouse/fp8');

  expect(request.body).toBe(
    '{"a":1,"provider":{"order":["greenhouse/fp8"],"allow_fallbacks":false}}',
  );
});
