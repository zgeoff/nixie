import type { ReadTx } from '@heynixie/kernel';
import type { BackupsScope, LastCheck } from '../types.ts';
import { toLastCheck } from './to-last-check.ts';

// The oldest check after a time that failed since the last one that passed, or null.
export async function readFirstFailedCheck(
  tx: Pick<ReadTx<BackupsScope>, 'db'>,
  afterMs: number,
): Promise<LastCheck | null> {
  const passed = await tx.db
    .selectFrom('backups_sets')
    .select((eb) => eb.fn.max('checked_seq').as('seq'))
    .where('check_outcome', '=', 'opens')
    .executeTakeFirst();

  const row = await tx.db
    .selectFrom('backups_sets')
    .selectAll()
    .where('check_outcome', '!=', 'opens')
    .where('checked_seq', '>', passed?.seq ?? 0)
    .where('checked_at_ms', '>', afterMs)
    .orderBy('checked_seq')
    .limit(1)
    .executeTakeFirst();

  return toLastCheck(row);
}
