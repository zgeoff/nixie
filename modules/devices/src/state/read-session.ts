import type { ReadTx } from '@heynixie/kernel';
import type { DeviceScope, SessionRow } from '../types.ts';

export function readSession(
  tx: ReadTx<DeviceScope>,
  key: 'session_id' | 'token_digest',
  value: string,
): Promise<SessionRow | undefined> {
  return tx.db.selectFrom('devices_sessions').selectAll().where(key, '=', value).executeTakeFirst();
}
