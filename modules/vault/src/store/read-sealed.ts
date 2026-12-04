import type { Log } from '@heynixie/log/records';
import type { VaultTables } from '../types';

type ReadableLog = Pick<Log, 'writer'>;

export async function readSealed(
  log: ReadableLog,
  keyID: string,
): Promise<Uint8Array<ArrayBuffer> | null> {
  const row = await log.writer.db
    .$extendTables<VaultTables>()
    .selectFrom('vault_sealed')
    .select('sealed')
    .where('key_id', '=', keyID)
    .executeTakeFirst();

  return row?.sealed ?? null;
}
