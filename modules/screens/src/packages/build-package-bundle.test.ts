import { expect, test } from 'bun:test';
import { buildPackageBundle } from './build-package-bundle.ts';
import { readBundledFile } from './read-bundled-file.ts';

test('it gives back each file of a bundle by its path, and null for any other', () => {
  const bundle = buildPackageBundle([
    { path: 'dist/ink.js', bytes: new TextEncoder().encode('draw()') },
    { path: 'empty.css', bytes: new Uint8Array() },
    { path: 'dist/ink.bin', bytes: new Uint8Array([0, 255, 10]) },
  ]);

  expect([
    readBundledFile(bundle, 'dist/ink.js'),
    readBundledFile(bundle, 'empty.css'),
    readBundledFile(bundle, 'dist/ink.bin'),
    readBundledFile(bundle, 'dist'),
  ]).toStrictEqual([
    new TextEncoder().encode('draw()'),
    new Uint8Array(),
    new Uint8Array([0, 255, 10]),
    null,
  ]);
});
