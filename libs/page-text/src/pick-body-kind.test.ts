import { expect, test } from 'bun:test';
import { pickBodyKind } from './pick-body-kind.ts';

test.each([
  ['text/html', 'html'],
  [' Text/HTML ; charset=utf-8', 'html'],
  ['application/xhtml+xml', 'html'],
  ['text/markdown', 'text'],
  ['application/json', 'text'],
  ['application/ld+json; charset=utf-8', 'text'],
  ['application/atom+xml', 'text'],
  ['image/svg+xml', 'text'],
  ['image/png', 'picture'],
  ['application/pdf', 'binary'],
  ['', 'binary'],
  [null, 'binary'],
] as const)('it reads the content type %p as %s', (contentType, kind) => {
  expect(pickBodyKind(contentType)).toBe(kind);
});
