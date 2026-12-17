import { expect, test } from 'bun:test';
import { zstdCompressSync } from 'node:zlib';
import { buildPlanRequest } from './build-plan-request.ts';

test('it sends the request to the responses path under the base URL', () => {
  expect(buildPlanRequest('https://gateway.test/plan/', {}).url).toBe(
    'https://gateway.test/plan/responses',
  );
});

test('it sends a compressed body as plain JSON with no content encoding', () => {
  const plan = buildPlanRequest('https://gateway.test/plan', {
    method: 'POST',
    headers: { 'content-encoding': 'zstd', 'content-type': 'application/json' },
    body: new Uint8Array(zstdCompressSync('{"model":"gpt-test-1"}')),
  });

  expect([plan.init.body, Object.fromEntries(new Headers(plan.init.headers))]).toStrictEqual([
    '{"model":"gpt-test-1"}',
    { 'content-type': 'application/json' },
  ]);
});

test('it keeps a plain body as it is', () => {
  const plan = buildPlanRequest('https://gateway.test/plan', { body: '{"model":"gpt-test-1"}' });

  expect(plan.init.body).toBe('{"model":"gpt-test-1"}');
});

test('it removes the account header and keeps the others', () => {
  const plan = buildPlanRequest('https://gateway.test/plan', {
    headers: new Headers({ 'chatgpt-account-id': 'acct-1', authorization: 'Bearer stand-in' }),
  });

  expect(Object.fromEntries(new Headers(plan.init.headers))).toStrictEqual({
    authorization: 'Bearer stand-in',
  });
});

test('it refuses a compressed body that is not bytes', () => {
  expect(() =>
    buildPlanRequest('https://gateway.test/plan', {
      headers: { 'content-encoding': 'zstd' },
      body: 'not bytes',
    }),
  ).toThrowWithMessage(TypeError, /compressed body that is not bytes/u);
});
