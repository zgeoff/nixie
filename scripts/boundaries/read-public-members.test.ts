import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { createTempDir } from '@zgeoff/testing/fs';
import { readPublicMembers } from './read-public-members.ts';
import { readWorkspacePackages } from './read-workspace-packages.ts';

function setupTest() {
  const root = createTempDir('public-members').path;

  return {
    write: (path: string, source: string) => Bun.write(join(root, path), source),
    writePackageManifest: (folder: string, entries: Record<string, unknown>) =>
      Bun.write(
        join(root, 'modules', folder, 'package.json'),
        JSON.stringify({ name: `@garden/${folder}`, exports: entries }),
      ),
    readMembers: async () => {
      const packages = await readWorkspacePackages(root);

      return readPublicMembers(
        root,
        packages.toSorted((left, right) => left.folder.localeCompare(right.folder)),
      );
    },
  };
}

test('it lists members only for their owner when another package reaches them first', async () => {
  const ctx = setupTest();

  await ctx.writePackageManifest('beds', {
    '.': './src/index.ts',
    './test-utils': './src/fixtures.ts',
  });

  await ctx.writePackageManifest('seeds', { '.': './src/index.ts' });
  await ctx.write('modules/beds/src/index.ts', "export type { Packet } from '@garden/seeds';");
  await ctx.write('modules/seeds/src/index.ts', "export type * from './packet.ts';");
  await ctx.write('modules/seeds/src/packet.ts', 'export interface Packet { variety: string }');

  const names = await ctx.readMembers();

  expect(names).toStrictEqual([
    '@garden/beds Packet',
    '@garden/seeds Packet',
    '@garden/seeds Packet.variety',
  ]);
});

test('it checks a file reached only through another package again on the next run', async () => {
  const ctx = setupTest();

  await ctx.writePackageManifest('beds', {
    '.': './src/index.ts',
    './test-utils': './src/helpers.ts',
  });

  await ctx.writePackageManifest('kernel', { '.': './src/index.ts' });
  await ctx.write('modules/beds/src/index.ts', "export type { Plant } from '@garden/kernel';");

  await ctx.write(
    'modules/kernel/src/index.ts',
    "export type { Plant } from '@garden/beds/test-utils';",
  );

  await ctx.write('modules/beds/src/helpers.ts', 'export interface Plant { leaves: number }');
  await ctx.readMembers();
  await ctx.write('modules/beds/src/helpers.ts', 'export interface { leaves: number }');

  await expect(ctx.readMembers()).rejects.toThrowWithMessage(
    SyntaxError,
    /^modules\/beds\/src\/helpers\.ts does not parse: /u,
  );
});

test('it refuses a missing file even when only an imported package needs it', async () => {
  const ctx = setupTest();

  await ctx.writePackageManifest('beds', { '.': './src/index.ts' });
  await ctx.writePackageManifest('kernel', { '.': './src/index.ts' });
  await ctx.write('modules/beds/src/index.ts', "export type { Plant } from '@garden/kernel';");
  await ctx.write('modules/kernel/src/index.ts', "export type { Plant } from './plant.ts';");

  await expect(ctx.readMembers()).rejects.toThrow(/plant\.ts/u);
});

test('it reads a package that imports a folder of generated code', async () => {
  const ctx = setupTest();

  await ctx.writePackageManifest('beds', { '.': './src/index.ts' });

  await ctx.write(
    'modules/beds/src/index.ts',
    "export { paint } from './generated/paint';\nexport interface Bed { rows: number }",
  );

  await ctx.write('modules/beds/src/generated/paint/index.js', "export * from './paint';");

  const names = await ctx.readMembers();

  expect(names).toStrictEqual(['@garden/beds Bed', '@garden/beds Bed.rows', '@garden/beds paint']);
});

test('it leaves kernel exports to the kernel check when there are no other packages', async () => {
  const ctx = setupTest();

  await ctx.writePackageManifest('kernel', { '.': { import: './src/index.ts' } });

  const names = await ctx.readMembers();

  expect(names).toStrictEqual([]);
});
