import { expect, onTestFinished, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readV1Packages } from './read-v1-packages.ts';
import type { V1Package } from './types.ts';

// The data folder of a v1 that kept leaflet with one file of 4 bytes.
function setupTest() {
  const sourceDir = mkdtempSync(join(tmpdir(), 'v1-packages-'));

  onTestFinished(() => {
    rmSync(sourceDir, { recursive: true, force: true });
  });

  const folder = join(sourceDir, 'device-packages', 'leaflet@1.9.4');

  mkdirSync(join(folder, 'dist'), { recursive: true });
  writeFileSync(join(folder, 'dist', 'map.js'), 'L={}');
  writeFileSync(join(sourceDir, 'keys'), 'key!');

  return {
    sourceDir,
    folder,
    read: async (recorded: Partial<V1Package>) => {
      const [found] = await readV1Packages(sourceDir, [
        {
          spec: 'leaflet@1.9.4',
          integrity: 'sha512-x',
          publisher: 'someone',
          bytes: 4,
          paths: ['dist/map.js'],
          atMs: 1000,
          ...recorded,
        },
      ]);

      return found;
    },
  };
}

test('it reads the files of a package that match what v1 recorded', async () => {
  const ctx = setupTest();

  const found = await ctx.read({});

  expect(found).toStrictEqual({
    spec: 'leaflet@1.9.4',
    integrity: 'sha512-x',
    publisher: 'someone',
    bytes: 4,
    paths: ['dist/map.js'],
    atMs: 1000,
    kind: 'read',
    files: [{ path: 'dist/map.js', bytes: new TextEncoder().encode('L={}') }],
  });
});

test.each([
  ['a file is gone', { paths: ['dist/map.js', 'dist/map.css'] }],
  ['the folder is gone', { spec: 'leaflet@1.9.5' }],
  ['a file stands where a folder should', { paths: ['dist/map.js/map.css'] }],
])('it says that a package is missing when %s', async (_what, recorded) => {
  const ctx = setupTest();

  const found = await ctx.read(recorded);

  expect(found?.kind).toBe('missing');
});

test.each([
  ['its size is another one', { bytes: 5 }],
  ['a path leaves its folder', { paths: ['../../keys'] }],
  ['its name leaves the folder of packages', { spec: '../keys@1.0.0', paths: ['keys'] }],
  ['it names a folder as a file', { paths: ['dist'] }],
  ['it is larger than a package may be', { bytes: 6 * 1024 * 1024 }],
])('it refuses a package when %s', async (_what, recorded) => {
  const ctx = setupTest();

  const found = await ctx.read(recorded);

  expect(found?.kind).toBe('differs');
});

test('it follows no link out of the folder', async () => {
  const ctx = setupTest();

  symlinkSync(join(ctx.sourceDir, 'keys'), join(ctx.folder, 'linked.js'));

  const found = await ctx.read({ paths: ['linked.js'] });

  expect(found?.kind).toBe('differs');
});
