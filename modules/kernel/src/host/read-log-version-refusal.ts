import type { EventLog, ReadTransaction } from '../core-tier/types.ts';
import { buildEventMigrationRefusal } from './build-event-migration-refusal.ts';
import type { MigrateRefusal } from './build-migrate-refusal.ts';

export async function readLogVersionRefusal(
  tx: ReadTransaction,
  log: Pick<EventLog, 'readMigrationRefusal' | 'readProjectionVersions'>,
  hasLedger: boolean,
): Promise<MigrateRefusal | null> {
  const unmigratable = await log.readMigrationRefusal(tx);

  if (unmigratable !== null) {
    return buildEventMigrationRefusal(unmigratable);
  }

  if (!hasLedger) {
    return null;
  }

  const versions = await log.readProjectionVersions(tx);

  return versions.kind === 'newer'
    ? {
        kind: 'refused',
        reason: 'newer-store',
        detail: `a newer release wrote this store: it holds version ${String(versions.recorded)} of ${versions.owner}.${versions.name}, and this release has version ${String(versions.installed)}`,
      }
    : null;
}
