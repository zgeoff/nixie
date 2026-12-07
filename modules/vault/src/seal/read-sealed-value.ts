import type { KeyStoreTables, Log } from '@heynixie/log/records';
import type { SealedColumn } from '../types';
import { parseSealedBytes } from './parse-sealed-bytes';
import { sealedKeyAlgorithm } from './write-sealed-value';

// Opens the value that writeSealedValue saved, or null when its key is gone or it fails to open
export async function readSealedValue(
  log: Pick<Log, 'writer' | 'deploymentKey'>,
  keyID: string,
  column: SealedColumn,
): Promise<string | null> {
  const row = await log.writer.keys
    .$extendTables<KeyStoreTables>()
    .selectFrom('record_keys')
    .select('wrapped')
    .where('key_id', '=', keyID)
    .executeTakeFirst();

  if (row === undefined) {
    return null;
  }

  const holder = await crypto.subtle
    .unwrapKey('raw', row.wrapped, log.deploymentKey, 'AES-KW', sealedKeyAlgorithm, true, ['sign'])
    .catch(() => null);

  if (holder === null) {
    return null;
  }

  const raw = await crypto.subtle.exportKey('raw', holder);

  return parseSealedBytes(new Uint8Array(raw), keyID, column);
}
