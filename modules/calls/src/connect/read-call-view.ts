import type { CallState, CallsContext, ReconnectCause } from '../types';
import type { CallEndedBy } from '../utils/call-ended-by';
import { readCall } from '../utils/read-call';

export interface CallView {
  readonly callID: string;
  readonly state: CallState;

  // the call's own thread
  readonly thread: string;
  readonly endedBy: CallEndedBy | null;

  // set while a live call needs a reconnect request from the carrying device
  readonly reconnect: ReconnectCause | null;
}

// What the carrying device reads of a call, or null for a call that does not exist. A live call
// with no speech session in this process, as after a restart, waits for a reconnect request as `restart`.
export async function readCallView(
  context: CallsContext,
  callID: string,
): Promise<CallView | null> {
  const call = await readCall(context.log.writer.db, callID);

  if (call === null) {
    return null;
  }

  const reconnect = call.state === 'live' ? pickReconnect(context, callID) : null;

  return { callID, state: call.state, thread: call.taskID, endedBy: call.endedBy, reconnect };
}

function pickReconnect(context: CallsContext, callID: string): ReconnectCause | null {
  const wait = context.runtime.reconnects.get(callID);

  if (wait !== undefined) {
    return wait.cause;
  }

  return context.sessions.has(callID) ? null : 'restart';
}
