import type { ActionOrigin, ReadTx, WiredRead, WiredTx } from '@heynixie/kernel';
import type {
  ForgottenMessage,
  OwnThreads,
  ReadRecord,
  RecordQuery,
  RecordedMessage,
  Threads,
} from '@heynixie/threads';
import type { Participant } from '../../ordinary/types.ts';
import type { CHAT_MESSAGE_TYPES } from '../chat-message-types.ts';
import type { ChatScope } from '../types.ts';

// What the operations do with the conversation's thread.
export interface ChatThread {
  readonly open: (wired: WiredTx) => Promise<void>;

  // Whether the agent that reads it has left the conversation or was retired, so nobody would answer.
  readonly readIsAgentGone: (wired: WiredRead) => Promise<boolean>;

  // The conversation's thread counts before anything opened it.
  readonly readHasThread: (wired: WiredRead, threadID: string) => Promise<boolean>;

  // The inbox of each agent that can take a turn in the thread now.
  readonly readTurnInboxIDs: (wired: WiredRead, threadID: string) => Promise<readonly string[]>;

  // The agents that take part in the thread now, none where the distribution has no such list.
  readonly readParticipants: (
    wired: WiredRead,
    threadID: string,
  ) => Promise<readonly Pick<Participant, 'agentID' | 'inboxID'>[]>;

  // Nothing while no thread is open.
  readonly readMessages: (
    wired: WiredRead,
    query: RecordQuery,
  ) => Promise<readonly RecordedMessage[]>;
  readonly deliver: Threads<typeof CHAT_MESSAGE_TYPES>['deliver'];
  readonly startFresh: (wired: WiredTx, inboxID: string) => Promise<void>;

  // Ends the turn that the inbox runs, or nothing while none does.
  readonly interrupt: OwnThreads['interrupt'];

  // Those of any inbox that the conversation feature runs.
  readonly readRecord: ReadRecord;
  readonly forgetMessage: (
    wired: WiredTx,
    inboxID: string,
    messageID: string,
  ) => Promise<ForgottenMessage>;
}

// A look at the store for the action that runs.
export interface AskedTx extends ReadTx<ChatScope> {
  readonly action: Pick<ActionOrigin, 'cause'>;
}
