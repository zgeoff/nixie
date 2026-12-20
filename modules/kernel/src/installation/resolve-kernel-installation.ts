import { openEventLog } from '@heynixie/events';
import { listOwnerSchemas } from '../host/list-owner-schemas.ts';
import type { ImportedActor } from '../host/types.ts';
import type { HeldInstallation } from './installation-key.ts';
import { resolveInstallation } from './resolve-installation.ts';
import type { ResolvedInstallation } from './resolve-installation.ts';
import type { InstallationRefusal } from './types.ts';

interface MigrateRefusal {
  readonly kind: 'refused';
  readonly reason: 'migrate';
  readonly detail: string;
}

// Migrates the kernel's own tables, then checks the key and resolves the installation for the step
// in one transaction, before any feature is built. It opens the log with no projection, because it
// appends no event, and the host brings every projection up to date when it starts.
export async function resolveKernelInstallation(
  held: HeldInstallation,
  step: 'start' | 'stage',
  imported: readonly ImportedActor[],
): Promise<ResolvedInstallation | InstallationRefusal | MigrateRefusal> {
  const schemas = listOwnerSchemas([]);

  const ledger = await held.store.readMigrations(schemas);

  if (ledger.pending > 0) {
    await held.beforeUpgrade();
  }

  const migrated = await held.store.runMigrations(schemas, held.clock.now());

  if (migrated.kind === 'refused') {
    return {
      kind: 'refused',
      reason: 'migrate',
      detail: `${migrated.owner} ${migrated.reason}: ${migrated.detail}`,
    };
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
      { step, declared: held.roles, imported, nowMs: held.clock.now(), ids: held.ids },
      check.kind === 'matched',
    );
  });
}
