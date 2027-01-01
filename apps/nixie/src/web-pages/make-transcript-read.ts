import type { AgentService } from '@heynixie/agent';
import type { ActionOrigin, WiredRead } from '@heynixie/kernel';
import { THREAD_SUBJECT_TYPE } from '@heynixie/threads';
import type { WebOptions } from '@heynixie/web-pages';

interface AskingCall {
  readonly callID: string;
  readonly hasEnded: boolean;

  // The inbox of the agent on the call, in the thread that the call belongs to.
  readonly agentInboxID: string;
}

export interface TranscriptReads {
  readonly agent: Pick<AgentService, 'readTranscript'>;

  // The call that asked for the action, or null.
  readonly readAskingCall: (
    wired: WiredRead,
    action: Pick<ActionOrigin, 'cause'>,
  ) => Promise<AskingCall | null>;
}

// Whose links and pages an action works with. A call keeps its own under its ID until it ends. The
// answer to what it asked for goes to the inbox of its agent from then on, so the links do too.
export function makeTranscriptRead(reads: TranscriptReads): WebOptions['readTranscript'] {
  return async (wired, action) => {
    const transcript = await reads.agent.readTranscript(wired, action);

    if (transcript !== null) {
      return transcript;
    }

    const call = await reads.readAskingCall(wired, action);

    if (call === null) {
      return null;
    }

    return call.hasEnded
      ? reads.agent.readTranscript(wired, {
          cause: [{ type: THREAD_SUBJECT_TYPE, id: call.agentInboxID }],
        })
      : { id: call.callID };
  };
}
