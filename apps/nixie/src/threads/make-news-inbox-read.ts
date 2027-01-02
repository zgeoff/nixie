import type { ComputerOptions } from '@heynixie/computer';
import type { ActionOrigin, WiredRead } from '@heynixie/kernel';
import { THREAD_SUBJECT_TYPE } from '@heynixie/threads';

type ReadAskingCall = (
  wired: WiredRead,
  action: Pick<ActionOrigin, 'cause'>,
) => Promise<{ readonly hasEnded: boolean; readonly agentInboxID: string } | null>;

// Makes the read of the thread that takes the news of a thread that was named before now. A call that
// has ended since takes no message.
export function makeNewsInboxRead(
  readAskingCall: ReadAskingCall,
): ComputerOptions['readNewsInbox'] {
  return async (wired, threadID) => {
    const call = await readAskingCall(wired, {
      cause: [{ type: THREAD_SUBJECT_TYPE, id: threadID }],
    });

    return call?.hasEnded === true ? call.agentInboxID : threadID;
  };
}
