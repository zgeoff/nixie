import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { Glob } from 'bun';
import { collectCrossImports } from './collect-cross-imports.ts';

test.each([
  [
    'system/shell/app-shell.tsx',
    '../../features/garden/garden-page.tsx',
    ['system/shell/app-shell.tsx imports features/garden/garden-page.tsx'],
  ],
  [
    'features/garden/bed.tsx',
    '../shed/tool.ts',
    ['features/garden/bed.tsx imports features/shed/tool.ts'],
  ],
  ['features/garden/bed.tsx', '../../system/act/run-operation.ts', []],
  ['features/garden/bed.tsx', './plot.ts', []],
  ['system/shell/app-shell.tsx', '../../start-web.tsx', []],
  ['system/shell/app-shell.tsx', '@heynixie/design-system/css', []],
  ['index.ts', './features/garden/garden-module.ts', []],
])('it reads %s importing %s as %o', (path, specifier, expected) => {
  expect(collectCrossImports([{ path, imports: [specifier] }])).toStrictEqual(expected);
});

test('it finds no system file importing a feature and no feature importing another', async () => {
  const root = join(import.meta.dir, '..', '..');

  const transpiler = new Bun.Transpiler({ loader: 'tsx' });

  const files = [];

  for await (const path of new Glob('{system,features}/**/*.{ts,tsx}').scan(root)) {
    const source = await Bun.file(join(root, path)).text();

    files.push({ path, imports: transpiler.scanImports(source).map((entry) => entry.path) });
  }

  expect(collectCrossImports(files)).toStrictEqual([]);
});
