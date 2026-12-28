import { parseStored } from '@heynixie/kernel';
import type { ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import { CALL_KINDS } from '../constants.ts';
import type { CallRow, CallsScope } from '../types.ts';

const reasoned = z.object({ reason: z.string() });

// Why the assistant rang, or null for a call the user started and for a reason that an earlier
// release forgot.
export async function readReason(
  tx: Pick<ReadTx<CallsScope>, 'readPayload'>,
  call: Pick<CallRow, 'opened_event_id' | 'started_by'>,
): Promise<string | null> {
  if (call.started_by === 'you') {
    return null;
  }

  const payload = await tx.readPayload(call.opened_event_id);

  return payload.kind === 'present'
    ? parseStored(CALL_KINDS.opened, reasoned, payload.payload).reason
    : null;
}
