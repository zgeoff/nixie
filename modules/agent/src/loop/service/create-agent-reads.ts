import type { ActionOrigin, ReadTx, WiredRead } from '@heynixie/kernel';
import { findAskingThread } from '@heynixie/threads';
import type { BuiltLoop } from '../build-loop-feature.ts';
import { readThreadCalls } from '../reads/read-thread-calls.ts';
import type { CallQuery, ThreadCalls, TranscriptRef } from '../reads/types.ts';
import { readNewestOpening } from '../state/read-newest-opening.ts';
import type { LoopScope } from '../types.ts';

export interface AgentReads {
  // What a model did on any thread, a task's too, past its summaries and fresh starts.
  readonly readCalls: (wired: WiredRead, query: CallQuery) => Promise<ThreadCalls>;

  // The transcript of the thread that asked for the action, or null for an action that no model's
  // thread asked for.
  readonly readTranscript: (
    wired: WiredRead,
    action: Pick<ActionOrigin, 'cause'>,
  ) => Promise<TranscriptRef | null>;

  // The model of the thread's newest transcript, or of the newest one before a place in the log. null
  // before the first.
  readonly readThreadModel: (
    wired: WiredRead,
    threadID: string,
    beforeSeq: number | null,
  ) => Promise<{ readonly provider: string; readonly model: string } | null>;
}

// What the distribution hands to the features that read a thread, each in the caller's transaction.
export function createAgentReads(
  loop: Pick<BuiltLoop, 'readPort'>,
  scrubText: (text: string) => string,
): AgentReads {
  const read = <T>(wired: WiredRead, work: (tx: ReadTx<LoopScope>) => Promise<T>): Promise<T> =>
    loop.readPort(wired, work);

  return {
    readCalls: (wired, query) => read(wired, (tx) => readThreadCalls(tx, query, scrubText)),
    readTranscript: async (wired, action) => {
      const threadID = findAskingThread(action.cause);

      if (threadID === null) {
        return null;
      }

      const opened = await read(wired, (tx) => readNewestOpening(tx, threadID));

      return opened === null ? null : { id: opened.eventID, openedSeq: opened.seq };
    },
    readThreadModel: async (wired, threadID, beforeSeq) => {
      const opened = await read(wired, (tx) => readNewestOpening(tx, threadID, beforeSeq));

      return opened?.provider === undefined
        ? null
        : { provider: opened.provider, model: opened.model };
    },
  };
}
