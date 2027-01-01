import { buildLogVersionReader, readKeyRingCheck } from '@heynixie/events';
import type { KeyRing, ReadTransaction, Store } from '../core-tier/types.ts';
import { KEY_REFUSAL } from '../installation/constants.ts';
import { findStoredIssue } from '../installation/find-stored-issue.ts';
import { pickInstallationGate } from '../installation/pick-installation-gate.ts';
import { pickInstallationState } from '../installation/pick-installation-state.ts';
import { readInstallationFacts } from '../installation/read-installation-facts.ts';
import type { Feature } from '../types.ts';
import { buildMigrateRefusal } from './build-migrate-refusal.ts';
import { listEventMigrations } from './list-event-migrations.ts';
import { listOwnedProjections } from './list-owned-projections.ts';
import { buildFeatureOwners, listOwnerSchemas } from './list-owner-schemas.ts';
import { readLogVersionRefusal } from './read-log-version-refusal.ts';

interface StoreRefusal {
  readonly kind: 'refused';
  readonly reason: string;
  readonly detail: string;
}

const UNREADABLE_STORE = {
  kind: 'refused',
  reason: 'store-unreadable',
  detail:
    'this release cannot read the store. Use the release that wrote it and convert a copy offline',
} as const;

export async function readStoreRefusal(
  store: Store,
  features: readonly Feature[],
  keyRing?: KeyRing,
): Promise<StoreRefusal | null> {
  const schemas = listOwnerSchemas(features);
  const projections = listOwnedProjections(features, buildFeatureOwners(features));

  const log = buildLogVersionReader(
    projections.flatMap((owned) => owned.projections),
    listEventMigrations(features),
  );

  try {
    const ledger = await store.readMigrations(schemas);

    if (ledger.refusal !== null) {
      return ledger.refusal.reason === 'database-ahead'
        ? buildMigrateRefusal(ledger.refusal)
        : UNREADABLE_STORE;
    }

    if (ledger.ran === 0) {
      return UNREADABLE_STORE;
    }

    return await store.withReadTransaction(async (tx) => {
      const versions = await readLogVersionRefusal(tx, log, true);

      if (versions !== null) {
        return versions.reason === 'newer-store' ? versions : UNREADABLE_STORE;
      }

      return readInstallationRefusal(tx, keyRing);
    });
  } catch (error) {
    // The fixed queries fail with SQLITE_ERROR when a required table or column is gone.
    if (error instanceof Error && 'code' in error && error.code === 'SQLITE_ERROR') {
      return UNREADABLE_STORE;
    }

    throw error;
  }
}

async function readInstallationRefusal(
  tx: ReadTransaction,
  keyRing: KeyRing | undefined,
): Promise<StoreRefusal | null> {
  const check = await readKeyRingCheck(tx, keyRing);

  if (check.kind === 'mismatched') {
    return KEY_REFUSAL;
  }

  const read = await readInstallationFacts(tx, check.kind !== 'unbound');

  if (read.kind === 'refused') {
    return UNREADABLE_STORE;
  }

  const gate = pickInstallationGate('start', pickInstallationState(read.facts), null);

  if (gate.kind === 'refused') {
    return gate;
  }

  const issue = findStoredIssue({ recorded: read.facts.row?.actors ?? [], stored: read.stored });

  return issue === null ? null : UNREADABLE_STORE;
}
