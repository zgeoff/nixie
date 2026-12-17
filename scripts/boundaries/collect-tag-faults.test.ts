import { expect, test } from 'bun:test';
import { collectTagFaults } from './collect-tag-faults.ts';

test.each([
  { folder: 'modules/core', group: 'modules', tag: 'core' },
  { folder: 'adapters/store-sqlite', group: 'adapters', tag: 'adapter' },
  { folder: 'modules/reminders', group: 'modules', tag: 'feature' },
  { folder: 'apps/nixie', group: 'apps', tag: 'distribution' },
  { folder: 'migration/v1-import', group: 'migration', tag: 'migration' },
] as const)('it finds no fault in $folder tagged $tag', (row) => {
  const name = `@heynixie/${row.folder.split('/')[1]}`;

  expect(
    collectTagFaults([
      {
        folder: row.folder,
        group: row.group,
        name,
        tags: [row.tag],
        description: 'a package for this test',
        exportKeys: ['.'],
      },
    ]),
  ).toStrictEqual([]);
});

test('it finds no fault in a testbed with no exports map', () => {
  expect(
    collectTagFaults([
      {
        folder: 'testbeds/reminders',
        group: 'testbeds',
        name: '@heynixie/reminders-testbed',
        tags: ['testbed'],
        description: 'a package for this test',
        exportKeys: null,
      },
    ]),
  ).toStrictEqual([]);
});

test.each([
  { case: 'no turbo.json', tags: null, fault: /modules\/alpha has no boundary tag/u },
  { case: 'an empty tags list', tags: [], fault: /modules\/alpha has no boundary tag/u },
  { case: 'two tags', tags: ['core', 'feature'], fault: /modules\/alpha has 2 tags/u },
  {
    case: 'a tag its folder refuses',
    tags: ['distribution'],
    fault: /modules\/alpha has the tag distribution, which modules\/alpha doesn't allow/u,
  },
  {
    case: 'a tag no rule defines',
    tags: ['runtime'],
    fault: /modules\/alpha has the tag runtime, which modules\/alpha doesn't allow/u,
  },
])('it reports a package with $case', (row) => {
  expect(
    collectTagFaults([
      {
        folder: 'modules/alpha',
        group: 'modules',
        name: '@heynixie/alpha',
        tags: row.tags,
        description: 'a package for this test',
        exportKeys: ['.'],
      },
    ]),
  ).toStrictEqual([expect.stringMatching(row.fault)]);
});

test('it reports a migration package tagged feature, so runtime packages can depend on it', () => {
  expect(
    collectTagFaults([
      {
        folder: 'migration/v1-import',
        group: 'migration',
        name: '@heynixie/v1-import',
        tags: ['feature'],
        description: 'a package for this test',
        exportKeys: ['.'],
      },
    ]),
  ).toStrictEqual([
    'migration/v1-import has the tag feature, which migration/v1-import doesn\'t allow; give migration/v1-import/turbo.json "tags": ["<tag>"] with one of: migration',
  ]);
});

test.each([
  { name: null, fault: 'modules/alpha is named nothing; name it @heynixie/alpha' },
  { name: '@other/alpha', fault: 'modules/alpha is named @other/alpha; name it @heynixie/alpha' },
])('it reports a package named $name', (row) => {
  expect(
    collectTagFaults([
      {
        folder: 'modules/alpha',
        group: 'modules',
        name: row.name,
        tags: ['feature'],
        description: 'a package for this test',
        exportKeys: ['.'],
      },
    ]),
  ).toStrictEqual([row.fault]);
});

test('it reports a testbed named like the package it tests', () => {
  expect(
    collectTagFaults([
      {
        folder: 'testbeds/alpha',
        group: 'testbeds',
        name: '@heynixie/alpha',
        tags: ['testbed'],
        description: 'a package for this test',
        exportKeys: null,
      },
    ]),
  ).toStrictEqual(['testbeds/alpha is named @heynixie/alpha; name it @heynixie/alpha-testbed']);
});

test.each([
  {
    case: 'no exports map',
    description: 'a package for this test',
    exportKeys: null,
    fault: /modules\/alpha has no "." export/u,
  },
  {
    case: 'no "." entry',
    description: 'a package for this test',
    exportKeys: ['./testing'],
    fault: /modules\/alpha has no "." export/u,
  },
  {
    case: 'a wildcard entry',
    description: 'a package for this test',
    exportKeys: ['.', './*'],
    fault: /modules\/alpha exports the pattern \.\/\*, which opens its private files/u,
  },
])('it reports a package with $case', (row) => {
  expect(
    collectTagFaults([
      {
        folder: 'modules/alpha',
        group: 'modules',
        name: '@heynixie/alpha',
        tags: ['feature'],
        description: 'a package for this test',
        exportKeys: row.exportKeys,
      },
    ]),
  ).toStrictEqual([expect.stringMatching(row.fault)]);
});

test('it reports a testbed with an exports map, since nothing may depend on it', () => {
  expect(
    collectTagFaults([
      {
        folder: 'testbeds/alpha',
        group: 'testbeds',
        name: '@heynixie/alpha-testbed',
        tags: ['testbed'],
        description: 'a package for this test',
        exportKeys: ['.'],
      },
    ]),
  ).toStrictEqual([expect.stringMatching(/testbeds\/alpha has an exports map/u)]);
});

test.each([{ tag: 'core' }, { tag: 'adapter' }, { tag: 'lib' }])(
  'it reports a new package under modules/ that tags itself $tag',
  (row) => {
    expect(
      collectTagFaults([
        {
          folder: 'modules/gamma',
          group: 'modules',
          name: '@heynixie/gamma',
          tags: [row.tag],
          description: 'a package for this test',
          exportKeys: ['.'],
        },
      ]),
    ).toStrictEqual([
      `modules/gamma has the tag ${row.tag}, which modules/gamma doesn't allow; give modules/gamma/turbo.json "tags": ["<tag>"] with one of: feature. Only the packages that scripts/boundaries/reserved-tags.ts names take a tag other than feature`,
    ]);
  },
);

test('it finds no fault in a new feature, with no change to the tooling', () => {
  expect(
    collectTagFaults([
      {
        folder: 'modules/gamma',
        group: 'modules',
        name: '@heynixie/gamma',
        tags: ['feature'],
        description: 'a package for this test',
        exportKeys: ['.'],
      },
    ]),
  ).toStrictEqual([]);
});

test.each([
  { folder: 'modules/storage', group: 'modules', tag: 'feature', allowed: 'core' },
  { folder: 'apps/web', group: 'apps', tag: 'distribution', allowed: 'client' },
] as const)('it reports the reserved package $folder tagged $tag', (row) => {
  const name = `@heynixie/${row.folder.split('/')[1]}`;

  expect(
    collectTagFaults([
      {
        folder: row.folder,
        group: row.group,
        name,
        tags: [row.tag],
        description: 'a package for this test',
        exportKeys: ['.'],
      },
    ]),
  ).toStrictEqual([
    `${row.folder} has the tag ${row.tag}, which ${row.folder} doesn't allow; give ${row.folder}/turbo.json "tags": ["<tag>"] with one of: ${row.allowed}`,
  ]);
});

test.each([
  { case: 'no description', description: null },
  { case: 'an empty description', description: '' },
])('it reports a package with $case, which the package map would leave blank', (row) => {
  expect(
    collectTagFaults([
      {
        folder: 'modules/alpha',
        group: 'modules',
        name: '@heynixie/alpha',
        description: row.description,
        tags: ['feature'],
        exportKeys: ['.'],
      },
    ]),
  ).toStrictEqual([
    'modules/alpha has no description; add "description" to its package.json, saying what it holds, and run bun run package-map',
  ]);
});
