import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import invariant from 'tiny-invariant';
import { vaultLockChangedCodec } from '../record/vault-lock-changed-codec';
import { readEntryByAccount } from '../store/read-entry-by-account';
import type { VaultContext } from '../types';

// Writes the record of a lock that seals an entry key directly, because no call seals one yet. The
// entry key ID names no key store row and the secret stays under its old key, so use it only for a
// test that reads which entries name an entry key, never for one that opens the secret.
export async function seedSealedEntry(context: VaultContext, account: string): Promise<string> {
  const entry = await readEntryByAccount(context.log.writer.db, account);

  invariant(entry !== undefined, 'the entry to seal exists');

  const entryKeyID = crypto.randomUUID();

  await withWriteTransaction(context.log.writer, (tx) =>
    writeRecordsInTransaction(tx, context.log, [
      {
        kind: vaultLockChangedCodec.kind,
        definitions: context.definitions(),
        payload: vaultLockChangedCodec.encode({
          entryID: entry.entry_id,
          isLocked: true,
          secretKeyID: entry.secret_key_id,
          version: entry.version + 1,
          entryKeyID,
        }),
      },
    ]),
  );

  return entryKeyID;
}
