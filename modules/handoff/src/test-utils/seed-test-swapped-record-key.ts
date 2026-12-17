import type { KeyStoreTables, LogTables } from '@heynixie/log/records';
import { startWriter } from '@heynixie/log/storage';
import invariant from 'tiny-invariant';

// Replaces the key of the record at a sequence with another key wrapped under the same deployment
// key, so the key opens and the text does not decrypt. The key store takes no write transaction,
// so the row goes in through v1's writer.
export async function seedTestSwappedRecordKey(
  sourceDir: string,
  deploymentKey: CryptoKey,
  sequence: number,
): Promise<void> {
  const writer = await startWriter({ dataDir: sourceDir });

  try {
    const row = await writer.db
      .$extendTables<LogTables>()
      .selectFrom('records')
      .select('key_id')
      .where('sequence', '=', sequence)
      .executeTakeFirst();

    const keyID = row?.key_id;

    invariant(typeof keyID === 'string', `the record ${String(sequence)} has no key`);

    const other = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, [
      'encrypt',
      'decrypt',
    ]);

    const wrapped = await crypto.subtle.wrapKey('raw', other, deploymentKey, 'AES-KW');

    await writer.keys
      .$extendTables<KeyStoreTables>()
      .updateTable('record_keys')
      .set({ wrapped: new Uint8Array(wrapped) })
      .where('key_id', '=', keyID)
      .execute();
  } finally {
    await writer.stop();
  }
}
