import { expect, test } from 'bun:test';
import { toPRFOutput } from './to-prf-output';

test('it returns a 32-byte PRF result as base64url', () => {
  const output = toPRFOutput(new Uint8Array(32).fill(7));

  expect(output).toBe(new Uint8Array(32).fill(7).toBase64({ alphabet: 'base64url' }));
});

test('it returns a 32-byte PRF result that an array buffer holds as base64url', () => {
  const output = toPRFOutput(new Uint8Array(32).fill(9).buffer);

  expect(output).toBe(new Uint8Array(32).fill(9).toBase64({ alphabet: 'base64url' }));
});

test.each([0, 31, 33])('it returns undefined for a PRF result of %d bytes', (length) => {
  expect(toPRFOutput(new Uint8Array(length).fill(7))).toBeUndefined();
});

test('it returns undefined for no PRF result', () => {
  expect(toPRFOutput(undefined)).toBeUndefined();
});
