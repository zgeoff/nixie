import type { KeyStoreTables } from '@heynixie/log/records';
import type { SealedColumn, VaultContext } from '../types';
import { buildSealedBytes } from './build-sealed-bytes';

export const sealedKeyAlgorithm = { name: 'HMAC', hash: 'SHA-256' } as const;

export interface KeyRow {
  // a key store ID that a committed mark already names
  readonly keyID: string;
  readonly column: SealedColumn;
  readonly value: string;
}

// Saves a value in the key store under a key ID that is marked already, wrapped by the deployment
// key, so the database holds no copy of it and a delete of the row destroys it.
export async function writeKeyRow(context: VaultContext, row: KeyRow): Promise<void> {
  const holder = await crypto.subtle.importKey(
    'raw',
    buildSealedBytes(row.keyID, row.column, row.value),
    sealedKeyAlgorithm,
    true,
    ['sign'],
  );

  const wrapped = await crypto.subtle.wrapKey('raw', holder, context.log.deploymentKey, 'AES-KW');

  await context.log.writer.keys
    .$extendTables<KeyStoreTables>()
    .insertInto('record_keys')
    .values({ key_id: row.keyID, wrapped: new Uint8Array(wrapped) })
    .execute();
}
