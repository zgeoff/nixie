import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import { vaultKeysDestroyedCodec } from '../record/vault-keys-destroyed-codec';
import { removeKeyMarks } from '../seal/remove-key-marks';
import type { VaultContext } from '../types';

interface KeysDestroyed {
  readonly entryID: string | null;
  readonly cause: 'lock' | 'unlock' | 'copy_removed' | 'swept';
}

// Writes the record that makes a backup due, once the keys are out of the key store, and returns its
// sequence. Write it after the removal: a set that started in between would read as covering keys
// that it still holds. It clears the marks of the removed keys in the same transaction.
export async function writeKeysDestroyed(
  context: VaultContext,
  destroyed: KeysDestroyed,
  keyIDs: readonly string[],
): Promise<number> {
  const records = await withWriteTransaction(context.log.writer, async (tx) => {
    const written = await writeRecordsInTransaction(tx, context.log, [
      {
        kind: vaultKeysDestroyedCodec.kind,
        definitions: context.definitions(),
        payload: vaultKeysDestroyedCodec.encode(destroyed),
      },
    ]);

    if (keyIDs.length > 0) {
      await removeKeyMarks(tx, keyIDs);
    }

    return written;
  });

  const [record] = records;

  if (record === undefined) {
    throw new Error('the keys-destroyed record was not written');
  }

  return record.sequence;
}
