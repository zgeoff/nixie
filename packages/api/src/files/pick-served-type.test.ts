import { expect, test } from 'bun:test';
import { pickServedType } from './pick-served-type.ts';

test.each([
  ['image/png', 'image/png'],
  ['IMAGE/JPEG', 'image/jpeg'],
  ['image/gif', 'image/gif'],
  ['image/webp', 'image/webp'],
  ['image/svg+xml', 'application/octet-stream'],
  ['text/html', 'application/octet-stream'],
  ['text/plain', 'application/octet-stream'],
  ['application/pdf', 'application/octet-stream'],
])('it serves %s as %s', (stored, served) => {
  expect(pickServedType(stored)).toBe(served);
});
