import type { VaultCredentialRef } from '@heynixie/credentials';
import type { Erasable } from '@heynixie/log/erasure';
import { withWriteTransaction } from '@heynixie/log/records';
import type { Log } from '@heynixie/log/records';
import { readEntryByID } from '../store/read-entry-by-id';
import type { VaultTables } from '../types';
import type { VaultErasureRequest } from './start-vault-erasure';
import { startVaultErasure } from './start-vault-erasure';

export interface VaultErasableOptions {
  readonly log: Pick<Log, 'writer'>;

  // waits for the reads and fills in flight on the entry, which the credential store's lock holds
  readonly removeCredential: (ref: VaultCredentialRef) => Promise<void>;
}

// The entry's runner methods. The hide waits for each read of the secret in flight, and the cleanup
// deletes the sealed values once the keys are gone. The entry keeps its row, its short ID, its
// origins and its username.
export function buildVaultErasable(options: VaultErasableOptions): Erasable<VaultErasureRequest> {
  return {
    start: (tx, request) => startVaultErasure(tx, request),
    hide: (target) => options.removeCredential({ backend: 'vault', entryID: target.targetID }),
    readChildren: () => Promise.resolve([]),
    toRequest: (target) => ({ entry: target.targetID }),
    cleanIndexes: async (target) => {
      await withWriteTransaction(options.log.writer, async (tx) => {
        const row = await readEntryByID(tx, target.targetID);

        if (row === undefined) {
          return;
        }

        await tx
          .$extendTables<VaultTables>()
          .deleteFrom('vault_sealed')
          .where('key_id', 'in', [row.label_key_id, row.secret_key_id])
          .execute();
      });
    },
  };
}
