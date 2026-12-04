import type { RevokeGuard } from '@heynixie/api';
import { removeSealedKeys } from '../seal/remove-sealed-keys';
import { writeKeyMark } from '../seal/write-key-mark';
import type { VaultContext, VaultTables } from '../types';
import { writeKeysDestroyed } from './write-keys-destroyed';

// The vault's claim on a passkey. A passkey that holds the last copy of a locked entry stays live, or
// the entry's secret would be lost. A passkey that holds a copy that is not the last loses its copies
// when it is revoked, and the keys that held them go once the revoke commits.
export function makeRevokeGuard(context: VaultContext): RevokeGuard {
  return {
    probeNeeded: async (tx, credentialID) => {
      const tables = tx.$extendTables<VaultTables>();

      const held = await tables
        .selectFrom('locked_wrappers')
        .innerJoin('vault_entries', 'vault_entries.entry_id', 'locked_wrappers.entry_id')
        .select('locked_wrappers.entry_id')
        .where('locked_wrappers.credential_id', '=', credentialID)
        .where('vault_entries.state', '!=', 'forgotten')
        .execute();

      for (const copy of held) {
        const others = await tables
          .selectFrom('locked_wrappers')
          .select('credential_id')
          .where('entry_id', '=', copy.entry_id)
          .where('credential_id', '!=', credentialID)
          .executeTakeFirst();

        if (others === undefined) {
          return true;
        }
      }

      return false;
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

      return async () => {
        await removeSealedKeys(
          context,
          copies.map((copy) => copy.key_id),
        );

        for (const entryID of new Set(copies.map((copy) => copy.entry_id))) {
          await writeKeysDestroyed(context, { entryID, cause: 'copy_removed' });
        }
      };
    },
  };
}
