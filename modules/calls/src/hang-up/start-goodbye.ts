import { ignoreRejection } from '@zgeoff/std';
import type { CallsContext } from '../types';
import { endCall } from '../utils/end-call';

export function startGoodbye(context: CallsContext, callID: string, delayMs: number): void {
  const pending = context.runtime.goodbyes;

  pending.get(callID)?.abort();

  const timer = new AbortController();

  pending.set(callID, timer);

  const wait = async () => {
    try {
      await context.clock.sleep(delayMs, timer.signal);

      if (timer.signal.aborted || pending.get(callID) !== timer) {
        return;
      }

      pending.delete(callID);

      if (context.runtime.hangUps.delete(callID)) {
        await endCall(context, callID, 'nixie');
      }
    } catch {
      if (!timer.signal.aborted) {
        context.logEvent('calls.goodbye_failed', { callID });
      }
    }
  };

  ignoreRejection(wait(), 'a failed hang up is logged as calls.goodbye_failed');
}
