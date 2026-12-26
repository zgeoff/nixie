import type { ReadTx } from '@heynixie/kernel';
import type { DeviceScope, PasskeyRow } from '../types.ts';

// A passkey, live or ended.
export function readPasskey(
  tx: ReadTx<DeviceScope>,
  key: 'action_digest' | 'credential_id' | 'passkey_id',
  value: string,
): Promise<PasskeyRow | undefined> {
  return tx.db.selectFrom('devices_passkeys').selectAll().where(key, '=', value).executeTakeFirst();
}
