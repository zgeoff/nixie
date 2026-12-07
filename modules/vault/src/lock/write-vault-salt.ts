import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import { vaultLockSaltMadeCodec } from '../record/vault-lock-salt-made-codec';
import type { VaultContext } from '../types';
import { readVaultLock } from './read-vault-lock';

const saltBytes = 32;

// Makes the vault salt when the vault has none. Nothing changes a salt once it is made, so a call
// on a vault that has one writes nothing.
export async function writeVaultSalt(context: VaultContext): Promise<void> {
  await withWriteTransaction(context.log.writer, async (tx) => {
    if ((await readVaultLock(tx)) !== null) {
      return;
    }

    const salt = crypto
      .getRandomValues(new Uint8Array(saltBytes))
      .toBase64({ alphabet: 'base64url', omitPadding: true });

    await writeRecordsInTransaction(tx, context.log, [
      {
        kind: vaultLockSaltMadeCodec.kind,
        definitions: context.definitions(),
        payload: vaultLockSaltMadeCodec.encode({ salt }),
      },
    ]);
  });
}
