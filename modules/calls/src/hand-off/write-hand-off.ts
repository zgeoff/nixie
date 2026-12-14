import { createShortID } from '@heynixie/db/database';
import { writeRecords } from '@heynixie/log/records';
import { callHandedOffCodec } from '../record/call-handed-off-codec';
import type { Call, CallsContext } from '../types';

// The task needs a durable wake. Only the live provider session holds the tool arguments.
export async function writeHandOff(
  context: CallsContext,
  call: Pick<Call, 'callID' | 'taskID'>,
  responseID: string,
): Promise<void> {
  await writeRecords(context.log, [
    {
      kind: callHandedOffCodec.kind,
      definitions: context.definitions(),
      thread: call.taskID,
      payload: callHandedOffCodec.encode({
        callID: call.callID,
        handOffID: responseID,
        shortID: createShortID(),
      }),
    },
  ]);
}
