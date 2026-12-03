import { expect, test } from 'bun:test';
import { parsePackedPackages } from './parse-packed-packages.ts';

test('it reads the name, the tarball and the sha256 of each packed package', () => {
  const text = JSON.stringify([
    { name: '@example/one', file: 'example-one-1.2.3.tgz', sha256: 'a'.repeat(64), extra: 1 },
  ]);

  expect(parsePackedPackages(text)).toStrictEqual([
    { name: '@example/one', file: 'example-one-1.2.3.tgz', sha256: 'a'.repeat(64) },
  ]);
});

test.each([
  ['a value that is no list', '{}'],
  ['an entry with no name', JSON.stringify([{ file: 'a.tgz', sha256: 'a'.repeat(64) }])],
  ['an entry with a short sha256', JSON.stringify([{ name: 'a', file: 'a.tgz', sha256: 'aa' }])],
  [
    'an entry whose file names another folder',
    JSON.stringify([{ name: 'a', file: '../a.tgz', sha256: 'a'.repeat(64) }]),
  ],
])('it refuses %s', (_name, text) => {
  expect(() => parsePackedPackages(text)).toThrow();
});
