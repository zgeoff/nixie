import { expect, test } from 'bun:test';
import { collectTagFaults } from './collect-tag-faults.ts';

test.each([
  { folder: 'packages/core', group: 'packages', tag: 'core' },
  { folder: 'packages/store-sqlite', group: 'packages', tag: 'adapter' },
  { folder: 'packages/reminders', group: 'packages', tag: 'feature' },
  { folder: 'distributions/nixie', group: 'distributions', tag: 'distribution' },
  { folder: 'migration/v1-import', group: 'migration', tag: 'migration' },
] as const)('it finds no fault in $folder tagged $tag', (row) => {
  const name = `@heynixie/${row.folder.split('/')[1]}`;

  expect(
    collectTagFaults([
      { folder: row.folder, group: row.group, name, tags: [row.tag], exportKeys: ['.'] },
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
        exportKeys: null,
      },
    ]),
  ).toStrictEqual([]);
});

test.each([
  { case: 'no turbo.json', tags: null, fault: /packages\/alpha has no boundary tag/u },
  { case: 'an empty tags list', tags: [], fault: /packages\/alpha has no boundary tag/u },
  { case: 'two tags', tags: ['core', 'feature'], fault: /packages\/alpha has 2 tags/u },
  {
    case: 'a tag its folder refuses',
    tags: ['distribution'],
    fault: /packages\/alpha has the tag distribution, which packages\/alpha doesn't allow/u,
  },
  {
    case: 'a tag no rule defines',
    tags: ['runtime'],
    fault: /packages\/alpha has the tag runtime, which packages\/alpha doesn't allow/u,
  },
])('it reports a package with $case', (row) => {
  expect(
    collectTagFaults([
      {
        folder: 'packages/alpha',
        group: 'packages',
        name: '@heynixie/alpha',
        tags: row.tags,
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
        exportKeys: ['.'],
      },
    ]),
  ).toStrictEqual([
    'migration/v1-import has the tag feature, which migration/v1-import doesn\'t allow; give migration/v1-import/turbo.json "tags": ["<tag>"] with one of: migration',
  ]);
});

test.each([
  { name: null, fault: 'packages/alpha is named nothing; name it @heynixie/alpha' },
  { name: '@other/alpha', fault: 'packages/alpha is named @other/alpha; name it @heynixie/alpha' },
])('it reports a package named $name', (row) => {
  expect(
    collectTagFaults([
      {
        folder: 'packages/alpha',
        group: 'packages',
        name: row.name,
        tags: ['feature'],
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
        exportKeys: null,
      },
    ]),
  ).toStrictEqual(['testbeds/alpha is named @heynixie/alpha; name it @heynixie/alpha-testbed']);
});

test.each([
  { case: 'no exports map', exportKeys: null, fault: /packages\/alpha has no "." export/u },
  { case: 'no "." entry', exportKeys: ['./testing'], fault: /packages\/alpha has no "." export/u },
  {
    case: 'a wildcard entry',
    exportKeys: ['.', './*'],
    fault: /packages\/alpha exports the pattern \.\/\*, which opens its private files/u,
  },
])('it reports a package with $case', (row) => {
  expect(
    collectTagFaults([
      {
        folder: 'packages/alpha',
        group: 'packages',
        name: '@heynixie/alpha',
        tags: ['feature'],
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
        exportKeys: ['.'],
      },
    ]),
  ).toStrictEqual([expect.stringMatching(/testbeds\/alpha has an exports map/u)]);
});

test.each([{ tag: 'core' }, { tag: 'adapter' }, { tag: 'lib' }])(
  'it reports a new package under packages/ that tags itself $tag',
  (row) => {
    expect(
      collectTagFaults([
        {
          folder: 'packages/gamma',
          group: 'packages',
          name: '@heynixie/gamma',
          tags: [row.tag],
          exportKeys: ['.'],
        },
      ]),
    ).toStrictEqual([
      `packages/gamma has the tag ${row.tag}, which packages/gamma doesn't allow; give packages/gamma/turbo.json "tags": ["<tag>"] with one of: feature. Only the packages that scripts/boundaries/reserved-tags.ts names take a tag other than feature`,
    ]);
  },
);

test('it finds no fault in a new feature, with no change to the tooling', () => {
  expect(
    collectTagFaults([
      {
        folder: 'packages/gamma',
        group: 'packages',
        name: '@heynixie/gamma',
        tags: ['feature'],
        exportKeys: ['.'],
      },
    ]),
  ).toStrictEqual([]);
});

test.each([
  { folder: 'packages/storage', tag: 'feature', allowed: 'core' },
  { folder: 'packages/store-sqlite', tag: 'core', allowed: 'adapter' },
])('it reports the reserved package $folder tagged $tag', (row) => {
  const name = `@heynixie/${row.folder.split('/')[1]}`;

  expect(
    collectTagFaults([
      { folder: row.folder, group: 'packages', name, tags: [row.tag], exportKeys: ['.'] },
    ]),
  ).toStrictEqual([
    `${row.folder} has the tag ${row.tag}, which ${row.folder} doesn't allow; give ${row.folder}/turbo.json "tags": ["<tag>"] with one of: ${row.allowed}`,
  ]);
});
