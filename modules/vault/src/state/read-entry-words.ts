import type { EntryWords, VaultReadTx } from '../types.ts';
import { parseVaultEvent } from './parse-vault-event.ts';

// The label and the username of each entry, by its ID. One whose record nixie can't open has none.
export async function readEntryWords(
  tx: Pick<VaultReadTx, 'db' | 'readPayloads'>,
  entryIDs: readonly string[],
): Promise<ReadonlyMap<string, EntryWords>> {
  const rows = await tx.db
    .selectFrom('vault_entries')
    .select(['entry_id', 'added_event_id'])
    .where('entry_id', 'in', entryIDs)
    .execute();

  const payloads = await tx.readPayloads(rows.map((row) => row.added_event_id));

  return new Map(
    rows.flatMap((row) => {
      const opened = payloads.get(row.added_event_id);

      return opened?.kind === 'present'
        ? [[row.entry_id, parseVaultEvent.entryWords(opened.payload)] as const]
        : [];
    }),
  );
}
