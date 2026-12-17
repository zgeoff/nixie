import type { ReadTx } from '@heynixie/kernel';
import type { CodeRow, DeviceScope } from '../types.ts';

export function readCode(
  tx: ReadTx<DeviceScope>,
  key: 'code_id' | 'code_digest',
  value: string,
): Promise<CodeRow | undefined> {
  return tx.db.selectFrom('devices_codes').selectAll().where(key, '=', value).executeTakeFirst();
}
