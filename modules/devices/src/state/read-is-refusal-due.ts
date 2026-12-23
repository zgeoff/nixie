import type { ReadTx } from '@heynixie/kernel';
import { REFUSED_INTERVAL_MS, UNKNOWN_TOKEN_SUBJECT } from '../constants.ts';
import type { DeviceScope } from '../types.ts';

// Whether an hour has passed since a refusal was recorded for the session, or, with null, for any
// token nixie never issued.
export async function readIsRefusalDue(
  tx: ReadTx<DeviceScope>,
  sessionID: string | null,
): Promise<boolean> {
  const last = await tx.db
    .selectFrom('devices_refusals')
    .select('refused_at_ms')
    .where('subject_id', '=', sessionID ?? UNKNOWN_TOKEN_SUBJECT.id)
    .executeTakeFirst();

  return last === undefined || tx.nowMs - last.refused_at_ms >= REFUSED_INTERVAL_MS;
}
