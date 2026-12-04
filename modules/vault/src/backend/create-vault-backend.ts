import type { VaultBackend } from '@heynixie/credentials';
import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import { vaultRevealedCodec } from '../record/vault-revealed-codec';
import { readSealedValue } from '../seal/read-sealed-value';
import { readEntryByID } from '../store/read-entry-by-id';
import type { VaultContext } from '../types';

// The vault as a backend of the credential store: an entry's removal counter and its opened secret.
// A forgotten entry has no secret, and a read for a client records the device that asked.
export function createVaultBackend(context: VaultContext): VaultBackend {
  return {
    readRemovalCounter: async (entryID) => {
      const row = await readEntryByID(context.log.writer.db, entryID);

      return row?.removal_counter ?? 0;
    },
    readSecret: async (entryID, reader) => {
      const row = await readEntryByID(context.log.writer.db, entryID);

      if (row === undefined || row.state === 'forgotten') {
        return null;
      }

      const secret = await readSealedValue(context.log, row.secret_key_id, 'secret');

      if (secret !== null && reader.kind === 'reveal') {
        await withWriteTransaction(context.log.writer, (tx) =>
          writeRecordsInTransaction(tx, context.log, [
            {
              kind: vaultRevealedCodec.kind,
              definitions: context.definitions(),
              payload: vaultRevealedCodec.encode({ entryID, deviceID: reader.device }),
            },
          ]),
        );
      }

      return secret;
    },
  };
}
