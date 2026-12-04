import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import { vaultEntryReadyCodec } from '../record/vault-entry-ready-codec';
import { readEntryByAccount } from '../store/read-entry-by-account';
import type { VaultContext } from '../types';

// Turns a pending entry ready. An entry that is ready, forgotten or unknown stays as it is.
export function writeEntryReady(context: VaultContext, account: string): Promise<boolean> {
  return withWriteTransaction(context.log.writer, async (tx) => {
    const row = await readEntryByAccount(tx, account);

    if (row === undefined || row.state !== 'pending') {
      return false;
    }

    await writeRecordsInTransaction(tx, context.log, [
      {
        kind: vaultEntryReadyCodec.kind,
        definitions: context.definitions(),
        payload: vaultEntryReadyCodec.encode({ entryID: row.entry_id }),
      },
    ]);

    return true;
  });
}
