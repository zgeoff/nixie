import { expect, onTestFinished, test } from 'bun:test';
import { mkdir, mkdtemp, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readUnusedNames } from './read-unused-names.ts';

async function setupTest() {
  const root = await mkdtemp(join(tmpdir(), 'nixie-unused-names-'));

  onTestFinished(() => rm(root, { recursive: true, force: true }));

  const files = {
    'package.json': JSON.stringify({
      name: 'yard',
      workspaces: ['modules/*'],
      scripts: { test: 'bun test' },
    }),
    'tsconfig.json': '{}',
    'knip.json':
      '{\n  // a comment, as the real one has\n  "bun": { "entry": ["**/*.test.ts"] }\n}',
    'modules/shed/package.json': JSON.stringify({
      name: '@yard/shed',
      exports: { '.': './src/index.ts' },
    }),
    'modules/beds/package.json': JSON.stringify({
      name: '@yard/beds',
      exports: { '.': './src/index.ts', './test-utils': './src/test-utils/index.ts' },
      dependencies: { '@yard/shed': 'workspace:*' },
    }),
    'modules/shed/src/index.ts': [
      'export const rake = 1;',
      'export const hoe = 2;',
      'export const hose = 3;',
      'export const spade = 4;',
      'export interface Bed { readonly rows: number }',
      'export interface Pot { readonly size: number }',
    ].join('\n'),
    'modules/beds/src/index.ts':
      "import { rake } from '@yard/shed';\nimport type { Bed } from '@yard/shed';\nexport const bed: Bed = { rows: rake };",
    'modules/beds/src/bed.test.ts':
      "import { hoe } from '@yard/shed';\nimport { wet } from './test-utils/index.ts';\nconsole.log(hoe, wet);",
    'modules/beds/src/test-utils/index.ts':
      "import { hose } from '@yard/shed';\nexport const wet = hose;",
  };

  await Promise.all(Object.entries(files).map(([path, text]) => Bun.write(join(root, path), text)));

  await mkdir(join(root, 'node_modules/@yard'), { recursive: true });
  await symlink(join(root, 'modules/shed'), join(root, 'node_modules/@yard/shed'));

  return { readUnusedNames: (users: 'product' | 'anywhere') => readUnusedNames(root, users) };
}

test('it returns each name that no other code or only a test uses, for the users in product', async () => {
  const ctx = await setupTest();
  const names = await ctx.readUnusedNames('product');

  expect(names).toIncludeSameMembers([
    { file: 'modules/beds/src/index.ts', name: 'bed' },
    { file: 'modules/shed/src/index.ts', name: 'hoe' },
    { file: 'modules/shed/src/index.ts', name: 'hose' },
    { file: 'modules/shed/src/index.ts', name: 'spade' },
    { file: 'modules/shed/src/index.ts', name: 'Pot' },
  ]);
});

test('it returns only the names that no test uses either, for the users anywhere', async () => {
  const ctx = await setupTest();
  const names = await ctx.readUnusedNames('anywhere');

  expect(names).toIncludeSameMembers([
    { file: 'modules/beds/src/index.ts', name: 'bed' },
    { file: 'modules/shed/src/index.ts', name: 'spade' },
    { file: 'modules/shed/src/index.ts', name: 'Pot' },
  ]);
});
