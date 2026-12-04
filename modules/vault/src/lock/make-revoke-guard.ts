import type { RevokeGuard } from '@heynixie/api';
import { removeKeyRows } from '../seal/remove-key-rows';
import { writeKeyMark } from '../seal/write-key-mark';
import type { VaultContext, VaultTables } from '../types';
import { probeLastCopy } from './probe-last-copy';
import { writeKeysDestroyed } from './write-keys-destroyed';

// The vault's claim on a passkey. A passkey that holds the last copy of a locked entry stays live, or
// the entry's secret would be lost. A passkey that holds a copy that is not the last loses its copies
// when it is revoked, and the keys that held them go once the revoke commits.
export function makeRevokeGuard(context: VaultContext): RevokeGuard {
  return {
    probeNeeded: (tx, credentialID) => probeLastCopy(tx, credentialID),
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
      };
    },
  };
}
