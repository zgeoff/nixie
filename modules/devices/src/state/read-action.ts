import type { ReadTx } from '@heynixie/kernel';
import type { ActionRow, DeviceScope } from '../types.ts';

export function readAction(
  tx: ReadTx<DeviceScope>,
  actionDigest: string,
): Promise<ActionRow | undefined> {
  return tx.db
    .selectFrom('devices_actions')
    .selectAll()
    .where('action_digest', '=', actionDigest)
    .executeTakeFirst();
}
