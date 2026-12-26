import { expect, test } from 'bun:test';
import { collectTableInventory } from './collect-table-inventory.ts';
import { v1Tables } from './v1-tables.ts';

test.each([
  ['records', 70, { class: 'imported', importer: 'history' }],
  [
    'threads',
    4,
    { class: 'derived', reason: 'an index of record sequences per thread, rebuilt from history' },
  ],
  ['notebook_notes', 0, { class: 'empty' }],
  ['moments', 3, { class: 'no-feature-yet', feature: 'moments' }],
  [
    'identities',
    2,
    {
      class: 'not-supported',
      feature: 'sign-in',
      reason: 'v1 sign-ins, which belong to the old server; each browser signs in once more',
    },
  ],
  [
    'enrolment_codes',
    1,
    { class: 'lapsed', reason: 'v1 enrolment codes lapse 15 minutes after they are issued' },
  ],
] as const)('it puts %s with %d rows in its class', (table, rows, expected) => {
  const inventory = collectTableInventory(
    new Map([[table, rows]]),
    new Map([['history', ['records']]]),
    v1Tables,
  );

  expect(inventory).toStrictEqual({ entries: [{ table, rows, ...expected }], refusals: [] });
});

test('it leaves a table waiting only for a feature that v2 has not ported', () => {
  const waiting = [...v1Tables].flatMap(([table, home]) =>
    home.kind === 'no-feature-yet' ? [table] : [],
  );

  expect(waiting.toSorted()).toStrictEqual([
    'moment_links',
    'moment_reflections',
    'moment_texts',
    'moments',
    'stored_credentials',
    'wallet_purchases',
  ]);
});

test('it lists every table of the source once, in name order', () => {
  const inventory = collectTableInventory(
    new Map([
      ['threads', 1],
      ['records', 2],
      ['mail_messages', 0],
    ]),
    new Map([['history', ['records']]]),
    v1Tables,
  );

  expect(inventory.entries.map((entry) => entry.table)).toStrictEqual([
    'mail_messages',
    'records',
    'threads',
  ]);
});

test('it refuses a table of a feature v2 has when no importer claims its rows', () => {
  const inventory = collectTableInventory(
    new Map([['reminders', 7]]),
    new Map([['history', ['records']]]),
    v1Tables,
  );

  expect(inventory).toStrictEqual({
    entries: [],
    refusals: [
      {
        code: 'table-unported',
        detail:
          'v2 has the feature, but no importer in this release carries reminders (7 rows, reminders); import with a release whose importer claims it, so nothing is lost',
      },
    ],
  });
});

test('it refuses a table v1 never had, naming it', () => {
  const inventory = collectTableInventory(
    new Map([['garden_beds', 0]]),
    new Map([['history', ['records']]]),
    v1Tables,
  );

  expect(inventory.refusals).toStrictEqual([
    {
      code: 'table-unknown',
      detail:
        'v1 at schema version 133 has no table garden_beds (0 rows); import only a source the supported v1 release wrote',
    },
  ]);
});

test('it imports a table an importer claims even when the catalog has no line for it', () => {
  const inventory = collectTableInventory(
    new Map([['garden_beds', 2]]),
    new Map([['garden', ['garden_beds']]]),
    v1Tables,
  );

  expect(inventory).toStrictEqual({
    entries: [{ table: 'garden_beds', rows: 2, class: 'imported', importer: 'garden' }],
    refusals: [],
  });
});

test('it refuses a table two importers claim', () => {
  const inventory = collectTableInventory(
    new Map([['records', 1]]),
    new Map([
      ['history', ['records']],
      ['reminders', ['records']],
    ]),
    v1Tables,
  );

  expect(inventory.refusals).toStrictEqual([
    { code: 'table-claimed-twice', detail: 'records by history and reminders' },
  ]);
});
