import { EVENTS_OWNER, openEventLog } from '@heynixie/events';
import type { EventLog, Store } from '../core-tier/types.ts';
import { buildMigrateRefusal } from '../host/build-migrate-refusal.ts';
import type { MigrateRefusal } from '../host/build-migrate-refusal.ts';
import { listOwnerSchemas } from '../host/list-owner-schemas.ts';
import type { HeldInstallation } from './installation-key.ts';
import type { UpgradeRefusal } from './open-installation.ts';
import { resolveInstallation } from './resolve-installation.ts';
import type { ResolvedInstallation } from './resolve-installation.ts';
import type { InstallationRefusal } from './types.ts';

const KEY_REFUSAL = {
  kind: 'refused',
  reason: 'key',
  detail: 'the root key is not the one this log was made with',
} as const;

// Checks the key before upgrading an existing log. After migration, checks it and resolves the
// installation in one transaction, before any feature is built. The host catches up the projections.
export async function resolveKernelInstallation(
  held: HeldInstallation,
  step: 'start' | 'stage',
): Promise<ResolvedInstallation | InstallationRefusal | MigrateRefusal | UpgradeRefusal> {
  const schemas = listOwnerSchemas([]);

  const ledger = await held.store.readMigrations(schemas);

  const log = openEventLog({
    keyRing: held.keyRing,
    ids: { uuid: () => held.ids.uuid() },
    projections: [],
    inMemory: [],
  });

  if (step === 'start' && ledger.pending > 0) {
    const mismatched = await probeMismatchedUpgradeKey(held.store, log);

    if (mismatched) {
      return KEY_REFUSAL;
    }
  }

  if (ledger.pending > 0) {
    const refusal = await held.beforeUpgrade();

    if (refusal !== null) {
      return refusal;
    }
  }

  const migrated = await held.store.runMigrations(schemas, held.clock.now());

  if (migrated.kind === 'refused') {
    return buildMigrateRefusal(migrated);
  }

  return held.store.withWriteTransaction(async (tx) => {
    const check = await log.checkKeyRing(tx);

    if (check.kind === 'mismatched') {
      return KEY_REFUSAL;
    }

    return resolveInstallation(
      tx,
      log,
      { step, declared: held.roles, nowMs: held.clock.now(), ids: held.ids },
      check.kind === 'matched',
    );
  });
}

async function probeMismatchedUpgradeKey(store: Store, log: EventLog): Promise<boolean> {
  const migrations = await store.readMigrations([EVENTS_OWNER]);

  if (migrations.pending === EVENTS_OWNER.migrations.length) {
    return false;
  }

  const check = await store.withReadTransaction(log.checkKeyRing);

  return check.kind === 'mismatched';
}
