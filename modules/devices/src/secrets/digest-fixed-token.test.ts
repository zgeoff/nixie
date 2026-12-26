import { expect, test } from 'bun:test';
import { digestFixedToken } from './digest-fixed-token.ts';

test('it gives the SHA-256 of a token in lowercase hex', () => {
  expect(digestFixedToken('abc')).toBe(
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
  );
});
