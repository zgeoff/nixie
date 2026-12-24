import type { EventLog } from '@heynixie/events';
import { importEvents } from '@heynixie/events/import';
import type { WriteTransaction } from '@heynixie/storage';
import { buildLockRecords } from './build-lock-records.ts';
import type { LocksImport } from './types.ts';

interface KeptLocks {
  // The ID of each secret's key here, in the order given. The import of the secret names it.
  readonly keyIDs: readonly string[];
}

// Keeps the locks of an earlier nixie in a new installation, or none. Only the import calls it, in the
// write that brings in the secrets under them.
export async function importLocks(
  tx: WriteTransaction,
  log: EventLog,
  given: LocksImport,
): Promise<KeptLocks> {
  const built = buildLockRecords(given);

  const result = await importEvents(tx, log, built.records);

  if (result.kind === 'refused') {
    throw new Error(`no lock was brought in: ${result.detail}`);
  }

  return { keyIDs: built.keyIDs };
}
