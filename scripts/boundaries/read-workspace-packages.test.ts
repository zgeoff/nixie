import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readWorkspacePackages } from './read-workspace-packages.ts';

async function setupTest() {
  const root = await mkdtemp(join(tmpdir(), 'nixie-workspace-packages-'));

  onTestFinished(() => rm(root, { recursive: true, force: true }));

  return { root, readWorkspacePackages: () => readWorkspacePackages(root) };
}

test.each([
  { folder: 'modules/kernel', kind: 'core' },
  { folder: 'modules/unheard-of', kind: 'feature' },
  { folder: 'libs/wire', kind: 'lib' },
  { folder: 'adapters/network', kind: 'adapter' },
  { folder: 'apps/web', kind: 'client' },
  { folder: 'apps/nixie', kind: 'distribution' },
  { folder: 'migration/v1-comparison', kind: 'migration' },
  { folder: 'testing/distribution', kind: 'testing' },
  { folder: 'verify', kind: 'verify' },
])('it reads $folder as a package of the kind $kind', async (row) => {
  const ctx = await setupTest();

  await Bun.write(
    join(ctx.root, row.folder, 'package.json'),
    JSON.stringify({
      name: '@heynixie/example',
      description: 'an example',
      exports: { '.': './src/index.ts' },
    }),
  );

  const packages = await ctx.readWorkspacePackages();

  expect(packages).toStrictEqual([
    {
      folder: row.folder,
      group: expect.any(String),
      kind: row.kind,
      name: '@heynixie/example',
      description: 'an example',
      exportKeys: ['.'],
      dependencyNames: [],
    },
  ]);
});

test('it reads the name of every package that a package.json depends on', async () => {
  const ctx = await setupTest();

  await Bun.write(
    join(ctx.root, 'libs/alpha/package.json'),
    JSON.stringify({
      dependencies: { '@heynixie/beta': 'workspace:*' },
      devDependencies: { zod: 'catalog:' },
      peerDependencies: { '@heynixie/gamma': 'workspace:*' },
      optionalDependencies: { '@heynixie/delta': 'workspace:*' },
    }),
  );

  const packages = await ctx.readWorkspacePackages();

  expect(packages.map((found) => found.dependencyNames)).toStrictEqual([
    ['@heynixie/beta', 'zod', '@heynixie/gamma', '@heynixie/delta'],
  ]);
});

test('it leaves out a folder with no package.json', async () => {
  const ctx = await setupTest();

  await Bun.write(join(ctx.root, 'modules/alpha/notes.txt'), 'no package here');

  const packages = await ctx.readWorkspacePackages();

  expect(packages).toStrictEqual([]);
});
