import { expect, test } from 'bun:test';
import { dirname, join, relative, resolve } from 'node:path';
import { collectRefusingEdges } from '@zgeoff/oxlint-config/import-zones';
import { $ } from 'bun';
import { readImportZones } from './scripts/boundaries/read-import-zones.ts';
import { readWorkspacePackages } from './scripts/boundaries/read-workspace-packages.ts';
import { reservedKinds } from './scripts/boundaries/reserved-kinds.ts';

async function setupTest() {
  const root = import.meta.dir;

  const options = await readImportZones(root);

  return {
    collectNames: (from: string, to: string) =>
      collectRefusingEdges(options, { from, to }).map((edge) => edge.name),

    // Each folder that a zone of named packages holds.
    readFolders: (zone: string) =>
      (options.zones?.[zone] ?? [])
        .flatMap((glob) => $.braces(glob))
        .filter((glob) => !glob.endsWith('/**')),

    // Each import of a workspace package or a relative file, as the rule resolves it.
    readImports: async () => {
      const [listed, packages] = await Promise.all([
        $`git ls-files modules libs adapters apps migration`.cwd(root).text(),
        readWorkspacePackages(root),
      ]);

      const folders = new Map(packages.map((entry) => [entry.name ?? '', entry.folder]));

      // lint skips the v1 recorder, which runs only inside a v1 checkout
      const files = listed
        .split('\n')
        .filter((file) => /\.tsx?$/u.test(file) && !file.includes('/recorder/'));

      const found = await Promise.all(
        files.map(async (file) => {
          const text = await Bun.file(join(root, file)).text();

          const specifiers = text.matchAll(/(?:\bfrom|\bimport)\s*\(?\s*'(?<name>[^'\n]+)'/gu);

          return [...specifiers].flatMap((match) => {
            const name = match.groups?.['name'] ?? '';

            if (name.startsWith('.')) {
              return [{ from: file, to: relative(root, resolve(root, dirname(file), name)) }];
            }

            const [scope, folder, ...subpath] = name.split('/');
            const target = folders.get(`${scope}/${folder}`);

            return target === undefined ? [] : [{ from: file, to: [target, ...subpath].join('/') }];
          });
        }),
      );

      return found.flat();
    },
  };
}

test('it refuses no import in the workspace', async () => {
  const ctx = await setupTest();
  const imports = await ctx.readImports();

  expect({
    isFull: imports.length > 5000,
    refused: imports.flatMap((edge) =>
      ctx.collectNames(edge.from, edge.to).map((name) => `${name}: ${edge.from} -> ${edge.to}`),
    ),
  }).toStrictEqual({ isFull: true, refused: [] });
});

test.each<{ from: string; to: string; names: string[] }>([
  { from: 'modules/memory/src/a.ts', to: 'modules/rules', names: ['module'] },
  { from: 'modules/memory/src/a.ts', to: 'adapters/network', names: ['module'] },
  {
    from: 'modules/memory/src/test-utils/a.ts',
    to: 'adapters/store-sqlite',
    names: ['test-store', 'module'],
  },
  { from: 'modules/unheard-of/src/a.ts', to: 'modules/rules', names: ['module'] },
  { from: 'modules/unheard-of/src/a.ts', to: 'modules/kernel', names: [] },
  { from: 'apps/nixie/src/a.ts', to: 'modules/unheard-of', names: [] },
  { from: 'modules/timers/src/a.ts', to: 'modules/search', names: ['core-service'] },
  { from: 'modules/timers/src/a.ts', to: 'modules/rules', names: ['module', 'core-service'] },
  { from: 'modules/kernel/src/a.ts', to: 'modules/timers', names: ['kernel'] },
  { from: 'modules/events/src/a.ts', to: 'modules/kernel', names: ['events'] },
  { from: 'modules/storage/src/a.ts', to: 'modules/events', names: ['storage'] },
  { from: 'modules/storage/src/a.ts', to: 'modules/rules', names: ['module', 'storage'] },
  { from: 'modules/threads/src/a.ts', to: 'modules/search', names: [] },
  { from: 'modules/threads/src/a.ts', to: 'modules/timers', names: ['threads'] },
  { from: 'modules/threads/src/a.test.ts', to: 'modules/timers', names: [] },
  { from: 'modules/threads/src/a.test.ts', to: 'modules/files', names: ['threads-tests'] },
  { from: 'libs/wire/src/a.ts', to: 'modules/kernel', names: ['lib'] },
  {
    from: 'adapters/network/src/a.ts',
    to: 'adapters/store-sqlite',
    names: ['test-store', 'adapter'],
  },
  { from: 'adapters/network/src/a.ts', to: 'modules/rules', names: ['adapter'] },
  { from: 'apps/web/src/a.ts', to: 'modules/rules', names: ['client'] },
  { from: 'apps/web/src/a.ts', to: 'libs/contract', names: [] },
  { from: 'apps/nixie/src/a.ts', to: 'migration/v1-import', names: ['distribution'] },
  { from: 'apps/nixie/src/a.ts', to: 'apps/web', names: ['distribution'] },
  { from: 'migration/v1-cli/src/a.ts', to: 'apps/web', names: ['migration'] },
  { from: 'apps/nixie/src/a.ts', to: 'modules/rules/src/b.ts', names: ['by-path'] },
  {
    from: 'apps/nixie/src/a.ts',
    to: 'migration/v1-import/src/index.ts',
    names: ['distribution', 'by-path'],
  },
  { from: 'apps/nixie/src/a.ts', to: 'apps/nixie/src/b.ts', names: [] },
  { from: 'modules/memory/src/a.ts', to: 'modules/agent/test-utils', names: ['test-utils'] },
  {
    from: 'modules/memory/src/a.ts',
    to: 'modules/memory/src/test-utils/b.ts',
    names: ['test-utils'],
  },
  { from: 'modules/memory/src/a.test.ts', to: 'modules/agent/test-utils', names: [] },
])('it answers $names for an import from $from to $to', async (row) => {
  const ctx = await setupTest();

  expect(ctx.collectNames(row.from, row.to)).toStrictEqual(row.names);
});

test('it holds the same packages in the core zone as the list of package kinds', async () => {
  const ctx = await setupTest();

  const core = Object.keys(reservedKinds).filter((folder) => reservedKinds[folder] === 'core');

  expect(ctx.readFolders('core').toSorted()).toStrictEqual(core.toSorted());
});

test('it gives each core package one tier inside core', async () => {
  const ctx = await setupTest();

  const tiers = ['storage', 'events', 'kernel', 'core-service', 'threads'];

  expect(tiers.flatMap((tier) => ctx.readFolders(tier)).toSorted()).toStrictEqual(
    ctx.readFolders('core').toSorted(),
  );
});
