import { expect, test } from 'bun:test';
import { collectUnaccountedRows } from './collect-unaccounted-rows.ts';

test.each([
  [
    'every row imported',
    [{ kind: 'rows', imported: 3, skipped: 0, pending: 0, unrepresentable: 0 }],
    0,
  ],
  [
    'rows split between the run and the conversion',
    [
      { kind: 'rows', imported: 1, skipped: 1, pending: 0, unrepresentable: 0 },
      { kind: 'rows', imported: 0, skipped: 0, pending: 0, unrepresentable: 1 },
    ],
    0,
  ],
  ['a table v2 rebuilds, with its reason', [{ kind: 'derived', reason: 'a search index' }], 0],
  [
    'one row omitted',
    [{ kind: 'rows', imported: 2, skipped: 0, pending: 0, unrepresentable: 0 }],
    1,
  ],
  [
    'one row too many',
    [{ kind: 'rows', imported: 4, skipped: 0, pending: 0, unrepresentable: 0 }],
    1,
  ],
  ['no account at all', [], 1],
] as const)('it reconciles a claimed table of 3 rows with %s', (_case, accounts, refusals) => {
  const found = collectUnaccountedRows(
    [{ table: 'garden_beds', rows: 3, class: 'imported', importer: 'garden' }],
    ['garden'],
    accounts.map((account) => ({ importer: 'garden', table: 'garden_beds', account })),
  );

  expect(found).toHaveLength(refusals);
});

test.each<readonly [string, number, number]>([
  ['passes a zero account', 0, 0],
  ['refuses an account of 1 row', 1, 1],
])('it %s for a claimed table the source does not hold', (_case, imported, refusals) => {
  const found = collectUnaccountedRows(
    [{ table: 'garden_beds', rows: 3, class: 'imported', importer: 'garden' }],
    ['garden'],
    [
      {
        importer: 'garden',
        table: 'garden_beds',
        account: { kind: 'rows', imported: 3, skipped: 0, pending: 0, unrepresentable: 0 },
      },
      {
        importer: 'garden',
        table: 'garden_sheds',
        account: { kind: 'rows', imported, skipped: 0, pending: 0, unrepresentable: 0 },
      },
    ],
  );

  expect(found).toHaveLength(refusals);
});

test('it refuses a zero account for a table the source holds and no importer claims', () => {
  const found = collectUnaccountedRows(
    [{ table: 'garden_sheds', rows: 0, class: 'no-feature-yet' }],
    ['garden'],
    [
      {
        importer: 'garden',
        table: 'garden_sheds',
        account: { kind: 'rows', imported: 0, skipped: 0, pending: 0, unrepresentable: 0 },
      },
    ],
  );

  expect(found).toHaveLength(1);
});

test('it names the counts and never a row when one is omitted', () => {
  expect(
    collectUnaccountedRows(
      [{ table: 'garden_beds', rows: 3, class: 'imported', importer: 'garden' }],
      ['garden'],
      [
        {
          importer: 'garden',
          table: 'garden_beds',
          account: { kind: 'rows', imported: 1, skipped: 1, pending: 0, unrepresentable: 0 },
        },
      ],
    ),
  ).toStrictEqual([
    {
      code: 'rows-unaccounted',
      detail:
        'the importers accounted for 2 of the 3 rows of garden_beds (imported 1, skipped 1, pending 0, unrepresentable 0); an importer must account for every row it claims, so none is lost',
    },
  ]);
});

test('it lets a claimed table with no rows go without an account', () => {
  expect(
    collectUnaccountedRows(
      [{ table: 'garden_beds', rows: 0, class: 'imported', importer: 'garden' }],
      ['garden'],
      [],
    ),
  ).toStrictEqual([]);
});

test.each([
  [
    'a derived account beside row counts',
    [
      { importer: 'garden', account: { kind: 'derived', reason: 'a search index' } },
      {
        importer: 'chores',
        account: { kind: 'rows', imported: 2, skipped: 0, pending: 0, unrepresentable: 0 },
      },
    ],
  ],
  [
    'a derived account from an importer that does not claim the table',
    [{ importer: 'chores', account: { kind: 'derived', reason: 'a search index' } }],
  ],
  [
    'a negative count that balances the total',
    [
      {
        importer: 'garden',
        account: { kind: 'rows', imported: 7, skipped: -2, pending: 0, unrepresentable: 0 },
      },
    ],
  ],
  [
    'a count that is not a whole number',
    [
      {
        importer: 'garden',
        account: { kind: 'rows', imported: 4.5, skipped: 0.5, pending: 0, unrepresentable: 0 },
      },
    ],
  ],
] as const)('it refuses a shared table of 5 rows with %s', (_case, accounts) => {
  const found = collectUnaccountedRows(
    [{ table: 'garden_jobs', rows: 5, class: 'imported', importer: 'garden' }],
    ['garden', 'chores'],
    accounts.map((entry) => ({ ...entry, table: 'garden_jobs' })),
  );

  expect(found).toSatisfyAny(
    (refusal: (typeof found)[number]) => refusal.code === 'rows-unaccounted',
  );
});

test('it refuses an account for a table that history reconciles on its own', () => {
  expect(
    collectUnaccountedRows(
      [{ table: 'records', rows: 5, class: 'imported', importer: 'history' }],
      ['garden'],
      [
        {
          importer: 'garden',
          table: 'records',
          account: { kind: 'rows', imported: 5, skipped: 0, pending: 0, unrepresentable: 0 },
        },
      ],
    ),
  ).toMatchObject([{ code: 'rows-unaccounted' }]);
});

test('it leaves the tables of an importer it was not given, such as history, to that importer', () => {
  expect(
    collectUnaccountedRows(
      [{ table: 'records', rows: 5, class: 'imported', importer: 'history' }],
      ['garden'],
      [],
    ),
  ).toStrictEqual([]);
});

test('it sums the accounts of two importers that share one claimed table', () => {
  expect(
    collectUnaccountedRows(
      [{ table: 'garden_jobs', rows: 3, class: 'imported', importer: 'garden' }],
      ['garden', 'chores'],
      [
        {
          importer: 'garden',
          table: 'garden_jobs',
          account: { kind: 'rows', imported: 2, skipped: 0, pending: 0, unrepresentable: 0 },
        },
        {
          importer: 'chores',
          table: 'garden_jobs',
          account: { kind: 'rows', imported: 0, skipped: 0, pending: 1, unrepresentable: 0 },
        },
      ],
    ),
  ).toStrictEqual([]);
});

test('it refuses an account for a table no importer claims', () => {
  expect(
    collectUnaccountedRows(
      [{ table: 'garden_beds', rows: 0, class: 'imported', importer: 'garden' }],
      ['garden'],
      [
        {
          importer: 'garden',
          table: 'garden_sheds',
          account: { kind: 'rows', imported: 1, skipped: 0, pending: 0, unrepresentable: 0 },
        },
      ],
    ),
  ).toMatchObject([{ code: 'rows-unaccounted' }]);
});
