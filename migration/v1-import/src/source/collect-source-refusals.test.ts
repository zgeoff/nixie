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

test('it refuses only the schema when the version is not the supported one', () => {
  const summary = buildSourceSummary({ schemaVersion: 131, openErasureIDs: ['e-1'] });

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
  ['task-unsupported', { otherTaskCount: 1 }],
  ['kind-unsupported', { records: [buildV1Record({ sequence: 1, kind: 'unknown.record' })] }],
] satisfies [string, Partial<SourceSummary>][])('it refuses %s', (code, overrides) => {
  expect(
    collectSourceRefusals(buildSourceSummary(overrides), new Map(), [], buildTableClaims()),
  ).toMatchObject([{ code }]);
});

test('it refuses a key that no erasure explains', () => {
  expect(
    collectSourceRefusals(
      buildSourceSummary(),
      new Map([[1, { kind: 'lost' }]]),
      [],
      buildTableClaims(),
    ),
  ).toMatchObject([{ code: 'key-lost' }]);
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

test('it refuses a non-empty table no importer claims, naming it and its rows', () => {
  const summary = buildSourceSummary({
    tableRowCounts: new Map([
      ['records', 1],
      ['mail_messages', 3],
    ]),
  });

  expect(collectSourceRefusals(summary, new Map(), [], buildTableClaims())).toStrictEqual([
    {
      code: 'table-unclaimed',
      detail:
        'no importer carries mail_messages (3 rows); this release cannot import that state without losing it',
    },
  ]);
});

test('it lets an empty unclaimed table through', () => {
  const summary = buildSourceSummary({
    tableRowCounts: new Map([
      ['records', 1],
      ['mail_messages', 0],
    ]),
  });

  expect(collectSourceRefusals(summary, new Map(), [], buildTableClaims())).toStrictEqual([]);
});

test('it lets an excluded table with rows through', () => {
  const summary = buildSourceSummary({
    tableRowCounts: new Map([
      ['records', 1],
      ['threads', 4],
    ]),
  });

  const withExclusion: TableClaims = {
    ...buildTableClaims(),
    excluded: new Map([['threads', 'rebuilt from records']]),
  };

  expect(collectSourceRefusals(summary, new Map(), [], withExclusion)).toStrictEqual([]);
});

test('it refuses a table two importers claim', () => {
  const twice: TableClaims = {
    importers: new Map([
      ['history', ['records']],
      ['reminders', ['records']],
    ]),
    excluded: new Map(),
  };

  expect(collectSourceRefusals(buildSourceSummary(), new Map(), [], twice)).toMatchObject([
    { code: 'table-claimed-twice', detail: 'records by history and reminders' },
  ]);
});
