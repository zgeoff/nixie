import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readPublicEntries } from './read-public-entries.ts';

async function setupTest() {
  const root = await mkdtemp(join(tmpdir(), 'nixie-public-entries-'));

  onTestFinished(() => rm(root, { recursive: true, force: true }));

  return {
    root,
    write: (path: string, text: string) => Bun.write(join(root, path), text),
  };
}

test('it reads every entry of the exports map, and tells the one for tests', async () => {
  const ctx = await setupTest();

  await ctx.write(
    'modules/shed/package.json',
    JSON.stringify({
      exports: {
        '.': './src/index.ts',
        './rack': './src/rack/index.ts',
        './test-utils': './src/test-utils/index.ts',
      },
    }),
  );

  await ctx.write('modules/shed/src/index.ts', "export { rake } from './rake.ts';");
  await ctx.write('modules/shed/src/rack/index.ts', "export * from './rack.ts';");
  await ctx.write('modules/shed/src/test-utils/index.ts', "export { hose } from './hose.ts';");

  const entries = await readPublicEntries(ctx.root, 'modules/shed');

  expect(entries).toStrictEqual([
    { file: 'modules/shed/src/index.ts', isForTests: false, hasStar: false, hasHidingTag: false },
    {
      file: 'modules/shed/src/rack/index.ts',
      isForTests: false,
      hasStar: true,
      hasHidingTag: false,
    },
    {
      file: 'modules/shed/src/test-utils/index.ts',
      isForTests: true,
      hasStar: false,
      hasHidingTag: false,
    },
  ]);
});

test.each([
  { source: "export type * from './rake.ts';", hasStar: true },
  { source: "export * as tools from './rake.ts';", hasStar: true },
  { source: "export/* all */ * from './rake.ts';", hasStar: true },
  { source: "const hose = 1; export * from './rake.ts';", hasStar: true },
  { source: "/* export * from './rake.ts'; */\nexport const hose = 1;", hasStar: false },
])('it reads hasStar as $hasStar in $source', async (row) => {
  const ctx = await setupTest();

  await ctx.write(
    'modules/shed/package.json',
    JSON.stringify({ exports: { '.': './src/index.ts' } }),
  );

  await ctx.write('modules/shed/src/index.ts', row.source);

  const entries = await readPublicEntries(ctx.root, 'modules/shed');

  expect(entries).toStrictEqual([
    {
      file: 'modules/shed/src/index.ts',
      isForTests: false,
      hasStar: row.hasStar,
      hasHidingTag: false,
    },
  ]);
});

test.each([
  { source: "/** @public */\nexport { rake } from './rake.ts';", hasHidingTag: true },
  { source: 'export const rake = 1; // The guide names it @public.', hasHidingTag: false },
])('it reads hasHidingTag as $hasHidingTag in $source', async (row) => {
  const ctx = await setupTest();

  await ctx.write(
    'modules/shed/package.json',
    JSON.stringify({ exports: { '.': './src/index.ts' } }),
  );

  await ctx.write('modules/shed/src/index.ts', row.source);

  const entries = await readPublicEntries(ctx.root, 'modules/shed');

  expect(entries).toStrictEqual([
    {
      file: 'modules/shed/src/index.ts',
      isForTests: false,
      hasStar: false,
      hasHidingTag: row.hasHidingTag,
    },
  ]);
});

test('it refuses an entry that gives more than one file', async () => {
  const ctx = await setupTest();

  await ctx.write(
    'modules/shed/package.json',
    JSON.stringify({ exports: { '.': { import: './src/index.ts' } } }),
  );

  await expect(readPublicEntries(ctx.root, 'modules/shed')).rejects.toThrowWithMessage(
    TypeError,
    'modules/shed/package.json gives . more than one file',
  );
});
