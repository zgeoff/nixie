import type { ReadTx } from '@heynixie/kernel';
import type { BackupsScope, LastCheck } from '../types.ts';
import { toLastCheck } from './to-last-check.ts';

// By the log's order, because the clock can go backwards between two checks.
export async function readLastCheck(
  tx: Pick<ReadTx<BackupsScope>, 'db'>,
): Promise<LastCheck | null> {
  const row = await tx.db
    .selectFrom('backups_sets')
    .selectAll()
    .where('checked_seq', 'is not', null)
    .orderBy('checked_seq', 'desc')
    .limit(1)
    .executeTakeFirst();

  return toLastCheck(row);
}
