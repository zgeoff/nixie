import { expect, test } from 'bun:test';
import { buildPackageBundle } from './build-package-bundle.ts';
import { parsePackageBundle } from './parse-package-bundle.ts';

test('it gives back each file of a bundle', () => {
  const files = [
    { path: 'dist/ink.js', bytes: new TextEncoder().encode('draw()') },
    { path: 'empty.css', bytes: new Uint8Array() },
    { path: 'dist/ink.bin', bytes: new Uint8Array([0, 255, 10]) },
  ];

  const parsed = parsePackageBundle(buildPackageBundle(files));
  const copied = parsed?.map((file) => ({ path: file.path, bytes: new Uint8Array(file.bytes) }));

  expect(copied).toStrictEqual(files);
});

test.each([
  ['nothing', new Uint8Array()],
  ['a length and no list', new Uint8Array([0, 0, 0, 9, 91])],
  ['a list of another shape', new Uint8Array([0, 0, 0, 3, 91, 49, 93])],
])('it refuses %s', (_what, bytes) => {
  expect(parsePackageBundle(bytes)).toBe(null);
});

test('it refuses a bundle with fewer bytes than its list says', () => {
  const whole = buildPackageBundle([{ path: 'ink.js', bytes: new Uint8Array(9) }]);

  expect(parsePackageBundle(whole.slice(0, -1))).toBe(null);
});
