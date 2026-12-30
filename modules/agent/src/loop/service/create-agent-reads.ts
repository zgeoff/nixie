import type { ActionOrigin, ReadTx, WiredRead } from '@heynixie/kernel';
import { findAskingThread } from '@heynixie/threads';
import type { BuiltLoop } from '../build-loop-feature.ts';
import { buildRequestInspector } from '../inspect/build-request-inspector.ts';
import type { RequestInspector } from '../inspect/types.ts';
import { readThreadToolUses } from '../reads/read-thread-tool-uses.ts';
import { readTurnFailures } from '../reads/read-turn-failures.ts';
import type {
  ThreadToolUses,
  ToolUseQuery,
  TranscriptRef,
  TurnFailureEntry,
  TurnFailureQuery,
} from '../reads/types.ts';
import { readNewestOpening } from '../state/read-newest-opening.ts';
import type { LoopScope } from '../types.ts';

export interface AgentReads {
  // Failed turns of an inbox, bounded by the log page. The caller authorizes the inbox first.
  readonly readTurnFailures: (
    wired: WiredRead,
    query: TurnFailureQuery,
  ) => Promise<readonly TurnFailureEntry[]>;
  readonly requestInspector: RequestInspector;

  // What a model did on any thread, a task's too, past its summaries and fresh starts.
  readonly readToolUses: (wired: WiredRead, query: ToolUseQuery) => Promise<ThreadToolUses>;

  // The transcript of the thread that asked for the action, or null for an action that no model's
  // thread asked for.
  readonly readTranscript: (
    wired: WiredRead,
    action: Pick<ActionOrigin, 'cause'>,
  ) => Promise<TranscriptRef | null>;

  // The model of the thread's newest transcript, or null before the first.
  readonly readThreadModel: (
    wired: WiredRead,
    threadID: string,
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
    readTurnFailures: (wired, query) => read(wired, (tx) => readTurnFailures(tx, query)),
    requestInspector: buildRequestInspector(loop, scrubText),
    readToolUses: (wired, query) => read(wired, (tx) => readThreadToolUses(tx, query, scrubText)),
    readTranscript: async (wired, action) => {
      const threadID = findAskingThread(action.cause);

      if (threadID === null) {
        return null;
      }

      const opened = await read(wired, (tx) => readNewestOpening(tx, threadID));

      return opened === null ? null : { id: opened.eventID, openedSeq: opened.seq };
    },
    readThreadModel: async (wired, threadID) => {
      const opened = await read(wired, (tx) => readNewestOpening(tx, threadID));

      return opened?.provider === undefined
        ? null
        : { provider: opened.provider, model: opened.model };
    },
  };
}
