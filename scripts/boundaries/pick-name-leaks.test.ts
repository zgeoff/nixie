import { expect, test } from 'bun:test';
import { collectNameLeaks } from '@zgeoff/chex/src/name-leaks/collect-name-leaks.ts';
import { readOxcParser } from '@zgeoff/chex/src/test-layout/read-oxc-parser.ts';
import { pickNameLeaks } from './pick-name-leaks.ts';

test('it checks the src folder of each core package for the name of each feature package', () => {
  expect(
    pickNameLeaks([
      {
        folder: 'modules/storage',
        group: 'modules',
        name: '@heynixie/storage',
        tags: ['core'],
        description: 'a package for this test',
        exportKeys: ['.'],
      },
      {
        folder: 'modules/events',
        group: 'modules',
        name: '@heynixie/events',
        tags: ['core'],
        description: 'a package for this test',
        exportKeys: ['.'],
      },
      {
        folder: 'modules/alpha',
        group: 'modules',
        name: '@heynixie/alpha',
        tags: ['feature'],
        description: 'a package for this test',
        exportKeys: ['.'],
      },
      {
        folder: 'adapters/store-sqlite',
        group: 'adapters',
        name: '@heynixie/store-sqlite',
        tags: ['adapter'],
        description: 'a package for this test',
        exportKeys: ['.'],
      },
      {
        folder: 'apps/nixie',
        group: 'apps',
        name: '@heynixie/nixie',
        tags: ['distribution'],
        description: 'a package for this test',
        exportKeys: ['.'],
      },
    ]),
  ).toStrictEqual({
    folders: ['modules/storage/src', 'modules/events/src'],
    names: ['alpha'],
    plainWords: ['code', 'memory', 'time'],
    ignoredIdentifiers: expect.any(Array),
    exceptions: [],
  });
});

test('it keeps an exception only when its file sits in a core package', () => {
  expect(
    pickNameLeaks([
      {
        folder: 'modules/kernel',
        group: 'modules',
        name: '@heynixie/kernel',
        tags: ['core'],
        description: 'a package for this test',
        exportKeys: ['.'],
      },
    ]).exceptions?.map((exception) => exception.where),
  ).toStrictEqual([
    'modules/kernel/src/authoring/meaning.ts',
    'modules/kernel/src/kernel-ops/kernel-op-schemas.ts',
    'modules/kernel/src/questions/question-schemas.ts',
    'modules/kernel/src/types.ts',
  ]);
});

test.each<{ source: string; leaks: string[] }>([
  { source: "export const first = 'name'.codePointAt(0);", leaks: [] },
  { source: 'export type Feed = MemoryProjection;', leaks: [] },
  { source: 'export const memory = 1;', leaks: [] },
  { source: "export const refused = { code: 'stale' };", leaks: [] },
  { source: 'export const timeMs = 1;', leaks: [] },
  { source: 'export const codeRunner = 1;', leaks: ['code'] },
  { source: 'export const memoryItems = 1;', leaks: ['memory'] },
  { source: 'export const timeZone = 1;', leaks: ['time'] },
  { source: "export const kind = 'time';", leaks: ['time'] },
])('it finds $leaks in a core file that says $source', async (row) => {
  const config = pickNameLeaks([
    {
      folder: 'modules/events',
      group: 'modules',
      name: '@heynixie/events',
      tags: ['core'],
      description: 'a package for this test',
      exportKeys: ['.'],
    },
  ]);

  const parser = await readOxcParser();

  expect(
    collectNameLeaks(
      parser,
      [{ path: 'modules/events/src/feed.ts', text: row.source }],
      ['code', 'memory', 'time'],
      {
        plainWords: config.plainWords ?? [],
        ignoredIdentifiers: config.ignoredIdentifiers ?? [],
      },
    ).map((leak) => leak.name),
  ).toStrictEqual(row.leaks);
});
