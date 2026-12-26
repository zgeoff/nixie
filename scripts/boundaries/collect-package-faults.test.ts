import { expect, test } from 'bun:test';
import { collectPackageFaults } from './collect-package-faults.ts';

test.each([
  { name: null, fault: 'modules/alpha is named nothing; name it @heynixie/alpha' },
  { name: '@other/alpha', fault: 'modules/alpha is named @other/alpha; name it @heynixie/alpha' },
])('it reports a package named $name', (row) => {
  expect(
    collectPackageFaults([
      {
        folder: 'modules/alpha',
        group: 'modules',
        name: row.name,
        kind: 'feature',
        description: 'a package for this test',
        exportKeys: ['.'],
      },
    ]),
  ).toStrictEqual([row.fault]);
});

test('it names a package under testing/ for tests', () => {
  expect(
    collectPackageFaults([
      {
        folder: 'testing/alpha',
        group: 'testing',
        name: '@heynixie/alpha',
        kind: 'testing',
        description: 'a package for this test',
        exportKeys: ['.'],
      },
    ]),
  ).toStrictEqual(['testing/alpha is named @heynixie/alpha; name it @heynixie/test-alpha']);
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
    collectPackageFaults([
      {
        folder: 'modules/alpha',
        group: 'modules',
        name: '@heynixie/alpha',
        kind: 'feature',
        description: 'a package for this test',
        exportKeys: row.exportKeys,
      },
    ]),
  ).toStrictEqual([expect.stringMatching(row.fault)]);
});

test("it finds no fault in a package with its folder's name, a public entry and a description", () => {
  expect(
    collectPackageFaults([
      {
        folder: 'modules/gamma',
        group: 'modules',
        name: '@heynixie/gamma',
        kind: 'feature',
        description: 'a package for this test',
        exportKeys: ['.'],
      },
    ]),
  ).toStrictEqual([]);
});

test.each([
  { case: 'no description', description: null },
  { case: 'an empty description', description: '' },
])('it reports a package with $case, which the package map would leave blank', (row) => {
  expect(
    collectPackageFaults([
      {
        folder: 'modules/alpha',
        group: 'modules',
        name: '@heynixie/alpha',
        description: row.description,
        kind: 'feature',
        exportKeys: ['.'],
      },
    ]),
  ).toStrictEqual([
    'modules/alpha has no description; add "description" to its package.json, saying what it holds, and run bun run package-map',
  ]);
});
