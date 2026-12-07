import type { RevokeGuard } from '@heynixie/api';
import { removeKeyRows } from '../seal/remove-key-rows';
import { writeKeyMark } from '../seal/write-key-mark';
import type { VaultContext, VaultTables } from '../types';
import { probeLastCopy } from './probe-last-copy';
import { probeLastLockCopy } from './probe-last-lock-copy';
import { removeLockCopy } from './remove-lock-copy';
import { writeKeysDestroyed } from './write-keys-destroyed';

// A passkey stays live while it holds the last copy of a locked entry's own key, or the vault's last
// lock copy while an entry is sealed to the lock public key, or a secret would be lost. Any other
// passkey loses its copies when it is revoked, and their keys go once the revoke commits.
export function makeRevokeGuard(context: VaultContext): RevokeGuard {
  return {
    probeNeeded: async (tx, credentialID) => {
      const holdsLastEntryCopy = await probeLastCopy(tx, credentialID);
      const holdsLastLockCopy = await probeLastLockCopy(tx, credentialID);

      return holdsLastEntryCopy || holdsLastLockCopy;
    },
    release: async (tx, credentialID) => {
      const tables = tx.$extendTables<VaultTables>();

      const copies = await tables
        .selectFrom('locked_wrappers')
        .select(['entry_id', 'key_id'])
        .where('credential_id', '=', credentialID)
        .execute();

      await tables
        .deleteFrom('locked_wrappers')
        .where('credential_id', '=', credentialID)
        .execute();

      for (const copy of copies) {
        await writeKeyMark(tx, context, copy.key_id);
      }

      const settleLockCopy = await removeLockCopy(context, tx, credentialID);

      return async () => {
        await removeKeyRows(
          context,
          copies.map((copy) => copy.key_id),
        );

        for (const entryID of new Set(copies.map((copy) => copy.entry_id))) {
          await writeKeysDestroyed(
            context,
            { entryID, cause: 'copy_removed' },
            copies.filter((copy) => copy.entry_id === entryID).map((copy) => copy.key_id),
          );
        }

        await settleLockCopy();
      };
    },
  };
}
