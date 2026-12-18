import { expect, test } from 'bun:test';
import { zstdCompressSync } from 'node:zlib';
import { toPlanRequest } from './to-plan-request.ts';

test('it undoes a compressed body, and drops only the account header', () => {
  const plain = toPlanRequest({
    method: 'POST',
    headers: { 'content-encoding': 'zstd', 'chatgpt-account-id': 'acct-1', accept: 'a/b' },
    body: new Uint8Array(zstdCompressSync('{"model":"gpt-test-1"}')),
  });

  expect([plain.body, Object.fromEntries(new Headers(plain.headers))]).toStrictEqual([
    '{"model":"gpt-test-1"}',
    { accept: 'a/b' },
  ]);
});

test('it keeps a plain body as it is', () => {
  expect(toPlanRequest({ body: '{"model":"gpt-test-1"}' }).body).toBe('{"model":"gpt-test-1"}');
});

test('it refuses a compressed body that is not bytes', () => {
  expect(() =>
    toPlanRequest({ headers: { 'content-encoding': 'zstd' }, body: 'not bytes' }),
  ).toThrow(TypeError);
});
