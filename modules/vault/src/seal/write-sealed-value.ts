import type { KeyStoreTables } from '@heynixie/log/records';
import { withWriteTransaction } from '@heynixie/log/records';
import type { SealedColumn, VaultContext, VaultTables } from '../types';
import { buildSealedBytes } from './build-sealed-bytes';

export const sealedKeyAlgorithm = { name: 'HMAC', hash: 'SHA-256' } as const;

// Saves a value in the key store under a random key ID, wrapped by the deployment key, so the
// database holds no copy of it and a delete of the row destroys it. The key is marked first, so a
// stop before a committed entry names it leaves a mark for the next start to find.
export async function writeSealedValue(
  context: VaultContext,
  column: SealedColumn,
  value: string,
): Promise<string> {
  const keyID = crypto.randomUUID();

  await withWriteTransaction(context.log.writer, (tx) =>
    tx
      .$extendTables<VaultTables>()
      .insertInto('vault_key_marks')
      .values({ key_id: keyID, marked_at: context.clock.now() })
      .execute(),
  );

  const holder = await crypto.subtle.importKey(
    'raw',
    buildSealedBytes(keyID, column, value),
    sealedKeyAlgorithm,
    true,
    ['sign'],
  );

  const wrapped = await crypto.subtle.wrapKey('raw', holder, context.log.deploymentKey, 'AES-KW');

  await context.log.writer.keys
    .$extendTables<KeyStoreTables>()
    .insertInto('record_keys')
    .values({ key_id: keyID, wrapped: new Uint8Array(wrapped) })
    .execute();

  return keyID;
}
