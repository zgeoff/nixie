import { expect, test } from 'bun:test';
import { buildSourceSummary } from '../test-utils/build-source-summary.ts';
import { buildTableClaims } from '../test-utils/build-table-claims.ts';
import { buildV1Record } from '../test-utils/build-v1-record.ts';
import type { SourceSummary, TableClaims } from './collect-source-refusals.ts';
import { collectSourceRefusals } from './collect-source-refusals.ts';

test('it finds nothing to refuse in a clean source', () => {
  expect(
    collectSourceRefusals(buildSourceSummary(), new Map(), [], buildTableClaims()),
  ).toStrictEqual([]);
});

test('it accepts the record v1 writes at each start', () => {
  const summary = buildSourceSummary({
    records: [buildV1Record({ sequence: 1, kind: 'server.started' })],
  });

  expect(collectSourceRefusals(summary, new Map(), [], buildTableClaims())).toStrictEqual([]);
});

test.each([132, 134])('it refuses v1 schema version %d, and names no other reason', (version) => {
  const summary = buildSourceSummary({ schemaVersion: version, openErasureIDs: ['e-1'] });

  expect(collectSourceRefusals(summary, new Map(), [], buildTableClaims())).toMatchObject([
    { code: 'schema-unsupported' },
  ]);
});

test.each([
  ['source-paused', { pauseCount: 1 }],
  ['erasure-open', { openErasureIDs: ['e-1'] }],
  ['purge-pending', { purgedKeyCount: 2 }],
  ['hold-open', { openProposalCount: 1 }],
  ['hold-open', { openActionCount: 1 }],
  ['kind-unsupported', { records: [buildV1Record({ sequence: 1, kind: 'Not A Kind' })] }],
] satisfies [string, Partial<SourceSummary>][])('it refuses %s', (code, overrides) => {
  expect(
    collectSourceRefusals(buildSourceSummary(overrides), new Map(), [], buildTableClaims()),
  ).toMatchObject([{ code }]);
});

test('it lets a key that no erasure explains through, for the import to list as missing, when keys.db holds the other keys', () => {
  expect(
    collectSourceRefusals(
      buildSourceSummary(),
      new Map([
        [1, { kind: 'lost' }],
        [2, { kind: 'present' }],
      ]),
      [],
      buildTableClaims(),
    ),
  ).toStrictEqual([]);
});

test("it refuses lost keys when keys.db holds none of the install's keys", () => {
  expect(
    collectSourceRefusals(
      buildSourceSummary(),
      new Map([
        [1, { kind: 'lost' }],
        [2, { kind: 'forgotten', erasedAtMs: 5000 }],
      ]),
      [],
      buildTableClaims(),
    ),
  ).toMatchObject([{ code: 'key-lost' }]);
});

test('it lets a well-formed kind no v1 release registers through, for the import to list as unrecognised', () => {
  const summary = buildSourceSummary({
    records: [buildV1Record({ sequence: 1, kind: 'synthetic.later_kind' })],
  });

  expect(collectSourceRefusals(summary, new Map(), [], buildTableClaims())).toStrictEqual([]);
});

test('it refuses a key that is present after v1 forgot its record', () => {
  expect(
    collectSourceRefusals(
      buildSourceSummary(),
      new Map([[1, { kind: 'contradicted' }]]),
      [],
      buildTableClaims(),
    ),
  ).toMatchObject([{ code: 'key-contradicted' }]);
});

test('it refuses a record that does not open', () => {
  expect(
    collectSourceRefusals(buildSourceSummary(), new Map(), [4], buildTableClaims()),
  ).toMatchObject([{ code: 'record-unreadable' }]);
});

test('it refuses a table of a feature v2 has when no importer claims its rows', () => {
  const summary = buildSourceSummary({
    tableRowCounts: new Map([
      ['records', 1],
      ['notebook_notes', 3],
    ]),
  });

  expect(collectSourceRefusals(summary, new Map(), [], buildTableClaims())).toStrictEqual([
    {
      code: 'table-unported',
      detail:
        'v2 has the feature, but no importer in this release carries notebook_notes (3 rows, notebook); import with a release whose importer claims it, so nothing is lost',
    },
  ]);
});

test('it lets a table of a feature v2 has not ported yet through, with its rows', () => {
  const summary = buildSourceSummary({
    tableRowCounts: new Map([
      ['records', 1],
      ['backup_sets', 3],
    ]),
  });

  expect(collectSourceRefusals(summary, new Map(), [], buildTableClaims())).toStrictEqual([]);
});

test('it lets an empty table of a feature v2 has through', () => {
  const summary = buildSourceSummary({
    tableRowCounts: new Map([
      ['records', 1],
      ['notebook_notes', 0],
    ]),
  });

  expect(collectSourceRefusals(summary, new Map(), [], buildTableClaims())).toStrictEqual([]);
});

test('it lets a derived table with rows through', () => {
  const summary = buildSourceSummary({
    tableRowCounts: new Map([
      ['records', 1],
      ['threads', 4],
    ]),
  });

  expect(collectSourceRefusals(summary, new Map(), [], buildTableClaims())).toStrictEqual([]);
});

test('it refuses a table v1 never had, even empty', () => {
  const summary = buildSourceSummary({
    tableRowCounts: new Map([
      ['records', 1],
      ['garden_beds', 0],
    ]),
  });

  expect(collectSourceRefusals(summary, new Map(), [], buildTableClaims())).toMatchObject([
    { code: 'table-unknown' },
  ]);
});

test('it refuses a table two importers claim', () => {
  const twice: TableClaims = {
    importers: new Map([
      ['history', ['records']],
      ['reminders', ['records']],
    ]),
    catalog: buildTableClaims().catalog,
  };

  expect(collectSourceRefusals(buildSourceSummary(), new Map(), [], twice)).toMatchObject([
    { code: 'table-claimed-twice', detail: 'records by history and reminders' },
  ]);
});
