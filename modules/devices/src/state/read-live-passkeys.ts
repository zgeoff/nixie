import type { ReadTx } from '@heynixie/kernel';
import type { DeviceScope, PasskeyRow } from '../types.ts';

// Every passkey that has not ended, oldest first.
export function readLivePasskeys(tx: ReadTx<DeviceScope>): Promise<readonly PasskeyRow[]> {
  return tx.db
    .selectFrom('devices_passkeys')
    .selectAll()
    .where('ended_at_ms', 'is', null)
    .orderBy('added_at_ms')
    .orderBy('passkey_id')
    .execute();
}
