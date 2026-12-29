import { ENTRY_SUBJECT_TYPE } from '../constants.ts';
import type { VaultReadTx, WaitingEntries } from '../types.ts';

// The sign-ups that stayed unfinished for so long that you were told, the first one first.
export async function readWaitingEntries(tx: Pick<VaultReadTx, 'db'>): Promise<WaitingEntries> {
  const rows = await tx.db
    .selectFrom('vault_entries')
    .leftJoin('vault_entry_sites', (join) =>
      join
        .onRef('vault_entry_sites.entry_id', '=', 'vault_entries.entry_id')
        .on('vault_entry_sites.place', '=', 0),
    )
    .select(['vault_entries.entry_id', 'overdue_at_ms', 'site'])
    .where('is_pending', '=', 1)
    .where('overdue_at_ms', 'is not', null)
    .orderBy('overdue_at_ms')
    .orderBy('vault_entries.entry_id')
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
              text: formatUnfinished(row.site),
            },
          ],
    ),
    nextAtMs: null,
  };
}

function formatUnfinished(site: string | null): string {
  return site === null
    ? "A sign-up isn't finished."
    : `Your sign-up at ${new URL(site).host} isn't finished.`;
}
