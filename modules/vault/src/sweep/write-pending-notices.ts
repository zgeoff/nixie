import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import { vaultEntryUnsettledCodec } from '../record/vault-entry-unsettled-codec';
import type { VaultContext, VaultTables } from '../types';

// Writes one `vault.entry_unsettled` record for each pending entry that waited longer than the
// config's `pending_notice_after` with no sign-in and has no notice yet. It returns how many it
// wrote. An entry never gets a second one, because nixie sends no reminder.
export function writePendingNotices(context: VaultContext): Promise<number> {
  return withWriteTransaction(context.log.writer, async (tx) => {
    const dueBeforeMs = context.log.writer.clock.now() - context.settings.pendingNoticeAfterMs;

    const rows = await tx
      .$extendTables<VaultTables>()
      .selectFrom('vault_entries')
      .select('entry_id')
      .where('state', '=', 'pending')
      .where('is_noticed', '=', 0)
      .where('created_at', '<=', dueBeforeMs)
      .execute();

    if (rows.length === 0) {
      return 0;
    }

    await writeRecordsInTransaction(
      tx,
      context.log,
      rows.map((row) => ({
        kind: vaultEntryUnsettledCodec.kind,
        definitions: context.definitions(),
        payload: vaultEntryUnsettledCodec.encode({ entryID: row.entry_id }),
      })),
    );

    return rows.length;
  });
}
