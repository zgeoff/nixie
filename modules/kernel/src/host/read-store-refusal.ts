import { buildLogVersionReader, readKeyRingCheck } from '@heynixie/events';
import type { KeyRing, ReadTransaction, Store } from '../core-tier/types.ts';
import { KEY_REFUSAL } from '../installation/constants.ts';
import { pickActorChanges } from '../installation/pick-actor-changes.ts';
import { pickInstallationGate } from '../installation/pick-installation-gate.ts';
import { pickInstallationState } from '../installation/pick-installation-state.ts';
import { readInstallationFacts } from '../installation/read-installation-facts.ts';
import type { Feature } from '../types.ts';
import { buildMigrateRefusal } from './build-migrate-refusal.ts';
import { listEventMigrations } from './list-event-migrations.ts';
import { listOwnedProjections } from './list-owned-projections.ts';
import { buildFeatureOwners, listOwnerSchemas } from './list-owner-schemas.ts';
import { readLogVersionRefusal } from './read-log-version-refusal.ts';

interface StoreRequirements {
  readonly features: readonly Feature[];
  readonly roles: Readonly<Record<string, string>>;
  readonly keyRing?: KeyRing | undefined;
  readonly isReplacing?: true;
}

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
  options: StoreRequirements,
): Promise<StoreRefusal | null> {
  const features = options.features;
  const schemas = listOwnerSchemas(features);
  const projections = listOwnedProjections(features, buildFeatureOwners(features));

  const log = buildLogVersionReader(
    projections.flatMap((owned) => owned.projections),
    listEventMigrations(features),
  );

  try {
    const ledger = await store.readMigrations(schemas);

    if (ledger.refusal !== null) {
      // An edited revision names what the database recorded. Only report names from the build.
      return ledger.refusal.reason === 'edited-revision'
        ? UNREADABLE_STORE
        : buildMigrateRefusal(ledger.refusal);
    }

    if (ledger.ran === 0) {
      return UNREADABLE_STORE;
    }

    return await store.withReadTransaction(async (tx) => {
      const versions = await readLogVersionRefusal(tx, log, true);

      if (versions !== null) {
        return versions.reason === 'newer-store' ? versions : UNREADABLE_STORE;
      }

      const issue = await readInstallationRefusal(tx, options);

      // A confirmed restore can repair a staged or damaged installation in a supported store.
      return options.isReplacing === true ? null : issue;
    });
  } catch (error) {
    // SQLite also gives a damaged header SQLITE_ERROR. Leave that to the store's recovery path.
    if (error instanceof Error && /^no such (?:table|column):/u.test(error.message)) {
      return UNREADABLE_STORE;
    }

    throw error;
  }
}

async function readInstallationRefusal(
  tx: ReadTransaction,
  options: StoreRequirements,
): Promise<StoreRefusal | null> {
  const check = await readKeyRingCheck(tx, options.keyRing);

  if (check.kind === 'mismatched') {
    return KEY_REFUSAL;
  }

  const read = await readInstallationFacts(tx, check.kind !== 'unbound');

  if (read.kind === 'refused') {
    return read;
  }

  const gate = pickInstallationGate('start', pickInstallationState(read.facts), null);

  if (gate.kind === 'refused') {
    return gate;
  }

  const changes = pickActorChanges({
    declared: Object.entries(options.roles).map(([role, label]) => ({ role, label })),
    stored: read.stored,
    recorded: read.facts.row?.actors ?? [],
  });

  if (changes.kind === 'changes') {
    return null;
  }

  // The stored role can be private. It needn't have come from the declared roles.
  return changes.reason === 'actors'
    ? {
        kind: 'refused',
        reason: 'actors',
        detail:
          'the stored actors do not match the installation record. Restore the store from a backup',
      }
    : changes;
}
