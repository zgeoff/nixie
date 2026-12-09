import { createShortID } from '@heynixie/db/database';
import { writeRecords } from '@heynixie/log/records';
import { callHandedOffCodec } from '../record/call-handed-off-codec';
import type { Call, CallsContext } from '../types';

export interface HandOffWrite {
  readonly handOffID: string;
  readonly request: string;
}

// Writes the hand-off on the call's thread. The small talk before it is already there, so the turn
// that the hand-off starts reads the call so far.
export async function writeHandOff(
  context: CallsContext,
  call: Pick<Call, 'callID' | 'taskID'>,
  handOff: HandOffWrite,
): Promise<void> {
  await writeRecords(context.log, [
    {
      kind: callHandedOffCodec.kind,
      definitions: context.definitions(),
      thread: call.taskID,
      payload: callHandedOffCodec.encode({
        callID: call.callID,
        handOffID: handOff.handOffID,
        shortID: createShortID(),
      }),
      erasable: { request: handOff.request },
    },
  ]);
}
