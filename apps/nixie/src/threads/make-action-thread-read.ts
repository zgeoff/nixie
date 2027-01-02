import type { ActionOrigin, WiredRead, createKernelPorts } from '@heynixie/kernel';
import { findAskingThread } from '@heynixie/threads';
import type { ReadActionThread } from '@heynixie/threads';

interface ActionThreadPorts {
  readonly readActionWork: ReturnType<typeof createKernelPorts>['readActionWork'];
  readonly readAskingCall: (
    wired: WiredRead,
    action: Pick<ActionOrigin, 'cause'>,
  ) => Promise<{ readonly hasEnded: boolean; readonly agentInboxID: string } | null>;
}

// Makes the read of the thread that an action came from, which is where its news goes back to.
export function makeActionThreadRead(ports: ActionThreadPorts): ReadActionThread {
  return async (wired, actionID) => {
    const work = await ports.readActionWork(wired, actionID);

    if (work === null) {
      return null;
    }

    const call = await ports.readAskingCall(wired, work);

    return call?.hasEnded === true ? call.agentInboxID : findAskingThread(work.cause);
  };
}
