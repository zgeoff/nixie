import { expect, test } from 'bun:test';
import { collectNameLeaks } from '@zgeoff/chex/src/name-leaks/collect-name-leaks.ts';
import { readOxcParser } from '@zgeoff/chex/src/test-layout/read-oxc-parser.ts';
import { pickNameLeaks } from './pick-name-leaks.ts';

test('it checks the src folder of each core package for each feature name and service key', () => {
  expect(
    pickNameLeaks([
      {
        folder: 'modules/storage',
        group: 'modules',
        name: '@heynixie/storage',
        kind: 'core',
        description: 'a package for this test',
        exportKeys: ['.'],
        dependencyNames: [],
      },
      {
        folder: 'modules/events',
        group: 'modules',
        name: '@heynixie/events',
        kind: 'core',
        description: 'a package for this test',
        exportKeys: ['.'],
        dependencyNames: [],
      },
      {
        folder: 'modules/alpha',
        group: 'modules',
        name: '@heynixie/alpha',
        kind: 'feature',
        description: 'a package for this test',
        exportKeys: ['.'],
        dependencyNames: [],
      },
      {
        folder: 'adapters/store-sqlite',
        group: 'adapters',
        name: '@heynixie/store-sqlite',
        kind: 'adapter',
        description: 'a package for this test',
        exportKeys: ['.'],
        dependencyNames: [],
      },
      {
        folder: 'apps/nixie',
        group: 'apps',
        name: '@heynixie/nixie',
        kind: 'distribution',
        description: 'a package for this test',
        exportKeys: ['.'],
        dependencyNames: [],
      },
    ]),
  ).toStrictEqual({
    folders: ['modules/storage/src', 'modules/events/src'],
    names: [
      'alpha',
      'devices',
      'timers',
      'search',
      'files',
      'secrets',
      'threads',
      'agent',
      'sandboxes',
    ],
    plainWords: ['calls', 'code', 'health', 'memory', 'places', 'texts', 'time'],
    ignoredIdentifiers: expect.any(Array),
    exceptions: [],
    owned: {
      agent: [],
      devices: [],
      files: [],
      sandboxes: [],
      search: [],
      secrets: [],
      threads: [],
      timers: [],
    },
  });
});

test('it checks a package for tests for each feature name, and lets it name the services', () => {
  const config = pickNameLeaks([
    {
      folder: 'testing/distribution',
      group: 'testing',
      name: '@heynixie/test-distribution',
      kind: 'testing',
      description: 'a package for this test',
      exportKeys: ['.'],
      dependencyNames: [],
    },
  ]);

  expect({
    folders: config.folders,
    excepted: config.exceptions?.map((exception) => ({
      where: exception.where,
      names: exception.names,
    })),
  }).toStrictEqual({
    folders: ['testing/distribution/src'],
    excepted: [
      {
        where: 'testing/distribution/src',
        names: ['devices', 'timers', 'search', 'files', 'secrets', 'threads', 'agent', 'sandboxes'],
      },
    ],
  });
});

test('it lets a core package that holds a service name that service', () => {
  expect(
    pickNameLeaks([
      {
        folder: 'modules/search',
        group: 'modules',
        name: '@heynixie/search',
        kind: 'core',
        description: 'a package for this test',
        exportKeys: ['.'],
        dependencyNames: [],
      },
    ]).owned,
  ).toStrictEqual({
    agent: [],
    devices: [],
    files: [],
    sandboxes: [],
    search: ['modules/search/src'],
    secrets: [],
    threads: [],
    timers: [],
  });
});

test('it keeps an exception only when its file sits in a core package', () => {
  expect(
    pickNameLeaks([
      {
        folder: 'modules/kernel',
        group: 'modules',
        name: '@heynixie/kernel',
        kind: 'core',
        description: 'a package for this test',
        exportKeys: ['.'],
        dependencyNames: [],
      },
    ]).exceptions?.map((exception) => exception.where),
  ).toStrictEqual([
    'modules/kernel/src/authoring/collect-marked-values.ts',
    'modules/kernel/src/authoring/field.ts',
    'modules/kernel/src/kernel-ops/kernel-op-schemas.ts',
    'modules/kernel/src/questions/question-schemas.ts',
    'modules/kernel/src/authoring/types.ts',
  ]);
});

test.each<{ source: string; leaks: string[] }>([
  { source: "export const first = 'name'.codePointAt(0);", leaks: [] },
  { source: 'export type Feed = MemoryProjection;', leaks: [] },
  { source: 'export const memory = 1;', leaks: [] },
  { source: 'export const calls = 1;', leaks: [] },
  { source: 'export const callsLive = 1;', leaks: ['calls'] },
  { source: "export const refused = { code: 'stale' };", leaks: [] },
  { source: 'export const timeMs = 1;', leaks: [] },
  { source: 'export const timeLimitMs = 1;', leaks: [] },
  { source: 'export const codeRunner = 1;', leaks: ['code'] },
  { source: 'export const memoryItems = 1;', leaks: ['memory'] },
  { source: 'export const timeZone = 1;', leaks: [] },
  { source: "export const kind = 'time';", leaks: ['time'] },
  { source: 'export const url = new URL("https://example.test").searchParams;', leaks: [] },
  { source: 'export const secret = 1;', leaks: [] },
  { source: 'export const file = 1;', leaks: [] },
  { source: "export const key = 'timers';", leaks: ['timers'] },
  { source: 'export const sandboxesOpen = 1;', leaks: ['sandboxes'] },
])('it finds $leaks in a core file that says $source', async (row) => {
  const config = pickNameLeaks([
    {
      folder: 'modules/events',
      group: 'modules',
      name: '@heynixie/events',
      kind: 'core',
      description: 'a package for this test',
      exportKeys: ['.'],
      dependencyNames: [],
    },
  ]);

  const parser = await readOxcParser();

  expect(
    collectNameLeaks(
      parser,
      [{ path: 'modules/events/src/feed.ts', text: row.source }],
      ['calls', 'code', 'memory', 'time', ...config.names],
      {
        plainWords: config.plainWords ?? [],
        ignoredIdentifiers: config.ignoredIdentifiers ?? [],
      },
    ).map((leak) => leak.name),
  ).toStrictEqual(row.leaks);
});
