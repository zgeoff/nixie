import type { KeyState } from '../history/collect-key-states.ts';
import type { Refusal } from '../types.ts';
import { collectTableInventory } from './collect-table-inventory.ts';
import type { V1Snapshot } from './read-v1-snapshot.ts';
import { isWellFormedKind } from './v1-record-kinds.ts';
import type { V1TableHome } from './v1-tables.ts';

// The v1 schema this importer reads: the migration count of upstream main at 47e72bf47.
export const supportedSchemaVersion = 132;

export interface TableClaims {
  // Tables each importer accounts for, keyed by importer name.
  readonly importers: ReadonlyMap<string, readonly string[]>;

  // Every v1 table and its place in v2, for the tables no importer claims.
  readonly catalog: ReadonlyMap<string, V1TableHome>;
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

  const states = [...keyStates.values()];
  const lostCount = states.filter((state) => state.kind === 'lost').length;

  if (lostCount > 0 && !states.some((state) => state.kind === 'present')) {
    refusals.push({
      code: 'key-lost',
      detail: `keys.db holds none of this install's record keys, and ${String(lostCount)} records have no key and no erasure behind it; take keys.db from the same stopped v1 as nixie.db`,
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

  const malformedKinds = source.records.filter((record) => !isWellFormedKind(record.kind));

  if (malformedKinds.length > 0) {
    refusals.push({
      code: 'kind-unsupported',
      detail: `${String(malformedKinds.length)} records have a kind no v1 release writes, not a dotted lower-case name (first: sequence ${String(malformedKinds[0]?.sequence)}); restore nixie.db from a backup`,
    });
  }

  refusals.push(
    ...collectTableInventory(source.tableRowCounts, claims.importers, claims.catalog).refusals,
  );

  return refusals;
}
