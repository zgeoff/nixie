import { openEventLog } from '@heynixie/events';
import { buildMigrateRefusal } from '../host/build-migrate-refusal.ts';
import type { MigrateRefusal } from '../host/build-migrate-refusal.ts';
import { listOwnerSchemas } from '../host/list-owner-schemas.ts';
import type { HeldInstallation } from './installation-key.ts';
import type { UpgradeRefusal } from './open-installation.ts';
import { resolveInstallation } from './resolve-installation.ts';
import type { ResolvedInstallation } from './resolve-installation.ts';
import type { InstallationRefusal } from './types.ts';

// Migrates the kernel's own tables, then checks the key and resolves the installation for the step
// in one transaction, before any feature is built. It opens the log with no projection, because it
// appends no event, and the host brings every projection up to date when it starts.
export async function resolveKernelInstallation(
  held: HeldInstallation,
  step: 'start' | 'stage',
): Promise<ResolvedInstallation | InstallationRefusal | MigrateRefusal | UpgradeRefusal> {
  const schemas = listOwnerSchemas([]);

  const ledger = await held.store.readMigrations(schemas);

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

  const log = openEventLog({
    keyRing: held.keyRing,
    ids: { uuid: () => held.ids.uuid() },
    projections: [],
    inMemory: [],
  });

  return held.store.withWriteTransaction(async (tx) => {
    const check = await log.checkKeyRing(tx);

    if (check.kind === 'mismatched') {
      return {
        kind: 'refused',
        reason: 'key',
        detail: 'the root key is not the one this log was made with',
      } as const;
    }

    return resolveInstallation(
      tx,
      log,
      { step, declared: held.roles, nowMs: held.clock.now(), ids: held.ids },
      check.kind === 'matched',
    );
  });
}
