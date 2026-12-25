import { expect, test } from 'bun:test';
import { parsePackageDocument } from './parse-package-document.ts';

function setupTest() {
  const integrity = `sha512-${'A'.repeat(86)}==`;

  return {
    integrity,
    spec: { name: 'chart.js', version: '4.4.6' },
    buildDocument: (changes: Readonly<Record<string, unknown>> = {}) =>
      JSON.stringify({
        name: 'chart.js',
        version: '4.4.6',
        _npmUser: { name: 'a-publisher' },
        dist: { integrity, unpackedSize: 2048 },
        ...changes,
      }),
  };
}

test('it reads the publisher, the size and the hash of the version asked for', () => {
  const ctx = setupTest();

  expect(parsePackageDocument(ctx.buildDocument(), ctx.spec)).toStrictEqual({
    integrity: ctx.integrity,
    unpackedBytes: 2048,
    publisher: 'a-publisher',
  });
});

test('it leaves out what the registry leaves out', () => {
  const ctx = setupTest();
  const dist = { integrity: ctx.integrity };
  const text = ctx.buildDocument({ dist, _npmUser: undefined });

  expect(parsePackageDocument(text, ctx.spec)).toStrictEqual({
    integrity: ctx.integrity,
    unpackedBytes: null,
    publisher: null,
  });
});

test.each([
  ['a document for another version', { version: '4.4.5' }],
  ['a document for another package', { name: 'other' }],
  ['a hash that is not sha512', { dist: { integrity: 'sha1-abc' } }],
  ['a document with no hash', { dist: {} }],
])('it refuses %s', (_what, changes) => {
  const ctx = setupTest();

  expect(parsePackageDocument(ctx.buildDocument(changes), ctx.spec)).toBe(null);
});

test('it refuses text that is no JSON', () => {
  const ctx = setupTest();

  expect(parsePackageDocument('<html>', ctx.spec)).toBe(null);
});
