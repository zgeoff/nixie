import { expect, test } from 'bun:test';
import { zstdCompressSync } from 'node:zlib';
import { toPlainBody } from './to-plain-body.ts';

test('it undoes a compressed body, and keeps the other headers', () => {
  const plain = toPlainBody({
    method: 'POST',
    headers: { 'content-encoding': 'zstd', 'chatgpt-account-id': 'acct-1' },
    body: new Uint8Array(zstdCompressSync('{"model":"gpt-test-1"}')),
  });

  expect([plain.body, Object.fromEntries(new Headers(plain.headers))]).toStrictEqual([
    '{"model":"gpt-test-1"}',
    { 'chatgpt-account-id': 'acct-1' },
  ]);
});

test('it keeps a plain body as it is', () => {
  expect(toPlainBody({ body: '{"model":"gpt-test-1"}' }).body).toBe('{"model":"gpt-test-1"}');
});

test('it refuses a compressed body that is not bytes', () => {
  expect(() => toPlainBody({ headers: { 'content-encoding': 'zstd' }, body: 'not bytes' })).toThrow(
    TypeError,
  );
});
