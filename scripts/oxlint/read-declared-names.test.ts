import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readDeclaredNames } from './read-declared-names.js';

async function setupTest() {
  const root = await mkdtemp(join(tmpdir(), 'nixie-declared-names-'));

  onTestFinished(() => rm(root, { recursive: true }));

  return {
    root,
    write: (path: string, text: string) => Bun.write(join(root, path), text),
  };
}

test.each([
  { written: "'beds'", how: 'as text' },
  { written: 'BEDS_FEATURE', how: 'in a constant' },
])('it finds the owner of a name by the name its feature gives $how', async (row) => {
  const ctx = await setupTest();

  await ctx.write(
    'modules/garden/src/index.ts',
    `const BEDS_FEATURE = 'beds';\n\nconst kit = defineFeature<BedTables>()({\n  name: ${row.written},\n});\n`,
  );

  await ctx.write('modules/garden/src/dig.ts', "export const DUG = 'beds.dug';\n");

  const names = readDeclaredNames(ctx.root);

  expect(
    ['beds.dug', 'beds.', 'beds.*', 'beds.d', 'beds.raked', 'beds'].map((name) =>
      names.findOwner(name),
    ),
  ).toStrictEqual(['garden', 'garden', 'garden', null, null, null]);
});

test("it takes no name from a test, or from a package's use of another's", async () => {
  const ctx = await setupTest();

  await ctx.write('modules/garden/src/dig.test.ts', "const dug = 'garden.dug';\n");
  await ctx.write('modules/garden/src/test-utils/rake.ts', "const raked = 'garden.raked';\n");
  await ctx.write('modules/shed/src/lock.ts', "const watered = 'garden.watered';\n");

  const names = readDeclaredNames(ctx.root);

  expect(
    ['garden.dug', 'garden.raked', 'garden.watered'].map((name) => names.findOwner(name)),
  ).toStrictEqual([null, null, null]);
});
