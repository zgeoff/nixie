import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import { vaultKeysDestroyedCodec } from '../record/vault-keys-destroyed-codec';
import type { VaultContext } from '../types';

interface KeysDestroyed {
  readonly entryID: string | null;
  readonly cause: 'lock' | 'unlock' | 'copy_removed' | 'swept';
}

// Writes the record that makes a backup due, once the keys are out of the key store, and returns its
// sequence, which a backup state reads from. Write it after the removal: a set that started in
// between would read as covering keys that it still holds.
export async function writeKeysDestroyed(
  context: VaultContext,
  destroyed: KeysDestroyed,
): Promise<number> {
  const records = await withWriteTransaction(context.log.writer, (tx) =>
    writeRecordsInTransaction(tx, context.log, [
      {
        kind: vaultKeysDestroyedCodec.kind,
        definitions: context.definitions(),
        payload: vaultKeysDestroyedCodec.encode(destroyed),
      },
    ]),
  );

  const [record] = records;

  if (record === undefined) {
    throw new Error('the keys-destroyed record was not written');
  }

  return record.sequence;
}
