import { ENTRY_SUBJECT_TYPE } from '../constants.ts';
import type { VaultReadTx, WaitingEntries } from '../types.ts';

// The sign-ups that stayed unfinished for so long that you were told, the first one first.
export async function readWaitingEntries(tx: Pick<VaultReadTx, 'db'>): Promise<WaitingEntries> {
  const rows = await tx.db
    .selectFrom('vault_entries')
    .select(['entry_id', 'overdue_at_ms'])
    .where('is_pending', '=', 1)
    .where('overdue_at_ms', 'is not', null)
    .orderBy('overdue_at_ms')
    .orderBy('entry_id')
    .execute();

  return {
    items: rows.flatMap((row) =>
      row.overdue_at_ms === null
        ? []
        : [
            {
              subject: { type: ENTRY_SUBJECT_TYPE, id: row.entry_id },
              sinceMs: row.overdue_at_ms,
              level: 'silent' as const,
            },
          ],
    ),
    nextAtMs: null,
  };
}
