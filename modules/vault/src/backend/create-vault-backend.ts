import type { VaultBackend } from '@heynixie/credentials';
import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import type { OpenKeys } from '../lock/create-open-keys';
import { readLockedSecret } from '../lock/read-locked-secret';
import { vaultRevealedCodec } from '../record/vault-revealed-codec';
import { readSealedValue } from '../seal/read-sealed-value';
import { readEntryByID } from '../store/read-entry-by-id';
import type { VaultContext } from '../types';

// The vault as a backend of the credential store: an entry's removal counter and its opened secret.
// A forgotten entry has no secret, and a read for a client records the device that asked. A locked
// entry's secret opens only while a call holds the entry's secret key open, for a reveal or a fill.
export function createVaultBackend(context: VaultContext, openKeys: OpenKeys): VaultBackend {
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

      const secret = await readEntrySecret(context, openKeys, row);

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

interface SecretRow {
  readonly entry_id: string;
  readonly secret_key_id: string;
  readonly is_locked: number;
}

async function readEntrySecret(
  context: VaultContext,
  openKeys: OpenKeys,
  row: SecretRow,
): Promise<string | null> {
  if (row.is_locked === 0) {
    return readSealedValue(context.log, row.secret_key_id, 'secret');
  }

  const key = openKeys.readKey(row.entry_id);

  if (key === null) {
    return null;
  }

  const secret = await readLockedSecret(
    context,
    { entryID: row.entry_id, secretKeyID: row.secret_key_id },
    key,
  );

  if (secret !== null) {
    openKeys.keepSecret(key, secret);
  }

  return secret;
}
