import type { WriteTx } from '@heynixie/kernel';
import type { CallParts, CallsScope } from '../types.ts';
import { writeCallEnd } from './write-call-end.ts';

// Ends a ring that nobody answered in its time.
export async function writeOldRingsEnded(
  tx: WriteTx<CallsScope>,
  parts: Pick<CallParts, 'options' | 'messages' | 'threads' | 'browsers'>,
): Promise<void> {
  const rings = await tx.db
    .selectFrom('calls_calls')
    .select('call_id')
    .where('state', '=', 'ringing')
    .where('ring_ends_at_ms', '<=', tx.nowMs)
    .execute();

  for (const ring of rings) {
    await writeCallEnd(tx, parts, { callID: ring.call_id, endedBy: 'missed' });
  }
}
