import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readPackageMap } from './read-package-map.ts';

async function setupTest() {
  const root = await mkdtemp(join(tmpdir(), 'nixie-package-map-'));

  onTestFinished(() => rm(root, { recursive: true, force: true }));

  return { root, readPackageMap: () => readPackageMap(root) };
}

test('it finds the package map of the code layout doc matching the packages; run bun run package-map when it fails', async () => {
  const doc = await readPackageMap(join(import.meta.dir, '../..'));

  expect(doc.expected).toBe(doc.current);
});

test('it finds a stale package map when a package changes what it holds', async () => {
  const ctx = await setupTest();

  await Bun.write(
    join(ctx.root, '.oxlintrc.json'),
    JSON.stringify({ rules: { 'zgeoff/import-zones': ['error', { zones: {}, edges: [] }] } }),
  );

  await Bun.write(
    join(ctx.root, 'libs/wire/package.json'),
    JSON.stringify({
      name: '@heynixie/wire',
      description: 'frames',
      exports: { '.': './src/index.ts' },
    }),
  );

  await Bun.write(
    join(ctx.root, 'docs/architecture/code-layout.md'),
    [
      '<!-- generated:packages -->',
      '',
      '| Package     | Kind | Holds         | Subpaths beside `.` |',
      '| ----------- | ---- | ------------- | ------------------- |',
      '| `libs/wire` | lib  | old frames    |                     |',
      '',
      '<!-- end generated:packages -->',
      '<!-- generated:edges -->',
      '<!-- end generated:edges -->',
      '',
    ].join('\n'),
  );

  const doc = await ctx.readPackageMap();

  expect(doc.expected).not.toBe(doc.current);
});

test('it reads no expected doc when the code layout doc lacks a marker', async () => {
  const ctx = await setupTest();

  await Bun.write(
    join(ctx.root, '.oxlintrc.json'),
    JSON.stringify({ rules: { 'zgeoff/import-zones': ['error', { zones: {}, edges: [] }] } }),
  );

  await Bun.write(join(ctx.root, 'docs/architecture/code-layout.md'), '# Code layout\n');

  const doc = await ctx.readPackageMap();

  expect(doc).toStrictEqual({ current: '# Code layout\n', expected: null });
});
