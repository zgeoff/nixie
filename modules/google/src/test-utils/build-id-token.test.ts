import { expect, test } from 'bun:test';
import { buildIDToken } from './build-id-token.ts';

test('it carries the claims in the middle part', () => {
  const token = buildIDToken({ sub: '1001', email: 'robin@library.example' });

  const claims: unknown = JSON.parse(
    Buffer.from(token.split('.')[1] ?? '', 'base64url').toString(),
  );

  expect(claims).toStrictEqual({ sub: '1001', email: 'robin@library.example' });
});
