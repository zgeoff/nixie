import type { KeyState } from '../history/collect-key-states.ts';
import type { Refusal } from '../types.ts';
import type { V1Snapshot } from './read-v1-snapshot.ts';
import { v1RecordKinds } from './v1-record-kinds.ts';

// The v1 schema this importer reads: the migration count of upstream main at 47e72bf47.
export const supportedSchemaVersion = 132;

export interface TableClaims {
  // Tables each importer accounts for, keyed by importer name.
  readonly importers: ReadonlyMap<string, readonly string[]>;

  // Tables the general importer leaves out, each with the reason a rebuild or the history covers it.
  readonly excluded: ReadonlyMap<string, string>;
}

export type SourceSummary = Pick<
  V1Snapshot,
  | 'schemaVersion'
  | 'records'
  | 'openErasureIDs'
  | 'purgedKeyCount'
  | 'pauseCount'
  | 'openProposalCount'
  | 'openActionCount'
  | 'otherTaskCount'
  | 'tableRowCounts'
>;

// Every reason the source cannot be imported as it stands, in the order an operator should fix
// them. An empty list lets the import go on.
export function collectSourceRefusals(
  source: SourceSummary,
  keyStates: ReadonlyMap<number, KeyState>,
  unreadableSequences: readonly number[],
  claims: TableClaims,
): Refusal[] {
  if (source.schemaVersion !== supportedSchemaVersion) {
    return [
      {
        code: 'schema-unsupported',
        detail: `the source is at v1 schema version ${String(source.schemaVersion)}, and this importer reads only ${String(supportedSchemaVersion)}; upgrade v1 to upstream 47e72bf47, stop it, and take a new fingerprint`,
      },
    ];
  }

  const refusals: Refusal[] = [];

  if (source.pauseCount > 0) {
    refusals.push({
      code: 'source-paused',
      detail:
        'v1 stopped while paused for a restore or recovery; start v1, let it finish, stop it, and take a new fingerprint',
    });
  }

  if (source.openErasureIDs.length > 0) {
    refusals.push({
      code: 'erasure-open',
      detail: `${String(source.openErasureIDs.length)} v1 erasures started and did not finish; start v1 so it finishes them, stop it, and take a new fingerprint`,
    });
  }

  if (source.purgedKeyCount > 0) {
    refusals.push({
      code: 'purge-pending',
      detail: `${String(source.purgedKeyCount)} purged record keys wait for deletion; start v1 once so it deletes them, stop it, and take a new fingerprint`,
    });
  }

  if (source.openProposalCount > 0 || source.openActionCount > 0) {
    refusals.push({
      code: 'hold-open',
      detail: `v1 holds ${String(source.openProposalCount)} open proposals and ${String(source.openActionCount)} unsettled actions; settle or cancel them in v1, stop it, and take a new fingerprint`,
    });
  }

  if (source.otherTaskCount > 0) {
    refusals.push({
      code: 'task-unsupported',
      detail: `v1 holds ${String(source.otherTaskCount)} tasks besides the conversation, and v2 has no tasks feature yet; finish or withdraw them in v1, stop it, and take a new fingerprint`,
    });
  }

  const lost = [...keyStates]
    .filter(([, state]) => state.kind === 'lost')
    .map(([sequence]) => sequence);

  if (lost.length > 0) {
    refusals.push({
      code: 'key-lost',
      detail: `${String(lost.length)} records have no key and no finished erasure explains it (first: sequence ${String(lost[0])}); restore keys.db from the backup that matches nixie.db`,
    });
  }

  const contradicted = [...keyStates]
    .filter(([, state]) => state.kind === 'contradicted')
    .map(([sequence]) => sequence);

  if (contradicted.length > 0) {
    refusals.push({
      code: 'key-contradicted',
      detail: `${String(contradicted.length)} records were forgotten in v1 but keys.db still holds their keys (first: sequence ${String(contradicted[0])}); keys.db is older than nixie.db, so take both from the same stopped v1`,
    });
  }

  if (unreadableSequences.length > 0) {
    refusals.push({
      code: 'record-unreadable',
      detail: `${String(unreadableSequences.length)} records do not open with the deployment key (first: sequence ${String(unreadableSequences[0])}); check the key file and that keys.db matches nixie.db`,
    });
  }

  const badKinds = [...new Set(source.records.map((record) => record.kind))].filter(
    (kind) => !v1RecordKinds.has(kind),
  );

  if (badKinds.length > 0) {
    refusals.push({
      code: 'kind-unsupported',
      detail: `v1 at schema version 132 writes no record of the kinds ${badKinds.join(', ')}; import only a source the supported v1 release wrote`,
    });
  }

  refusals.push(...collectTableRefusals(source.tableRowCounts, claims));

  return refusals;
}

function collectTableRefusals(
  tableRowCounts: ReadonlyMap<string, number>,
  claims: TableClaims,
): Refusal[] {
  const owners = new Map<string, string[]>();

  for (const [importer, tables] of claims.importers) {
    for (const table of tables) {
      owners.set(table, [...(owners.get(table) ?? []), importer]);
    }
  }

  for (const table of claims.excluded.keys()) {
    owners.set(table, [...(owners.get(table) ?? []), 'excluded']);
  }

  const twice = [...owners].filter(([, names]) => names.length > 1);

  const unclaimed = [...tableRowCounts]
    .filter(([table, rows]) => rows > 0 && !owners.has(table))
    .map(([table, rows]) => `${table} (${String(rows)} rows)`);

  const refusals: Refusal[] = [];

  if (twice.length > 0) {
    refusals.push({
      code: 'table-claimed-twice',
      detail: twice.map(([table, names]) => `${table} by ${names.join(' and ')}`).join('; '),
    });
  }

  if (unclaimed.length > 0) {
    refusals.push({
      code: 'table-unclaimed',
      detail: `no importer carries ${unclaimed.join(', ')}; this release cannot import that state without losing it`,
    });
  }

  return refusals;
}
