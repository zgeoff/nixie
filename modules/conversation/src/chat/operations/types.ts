import type { WiredRead, WiredTx } from '@heynixie/kernel';
import type { ForgottenMessage, RecordQuery, RecordedMessage, Threads } from '@heynixie/threads';
import type { CHAT_MESSAGE_TYPES } from '../chat-message-types.ts';

// What the operations do with the conversation's thread.
export interface ChatThread {
  readonly open: (wired: WiredTx) => Promise<void>;

  // Nothing while no thread is open.
  readonly readMessages: (
    wired: WiredRead,
    query: RecordQuery,
  ) => Promise<readonly RecordedMessage[]>;
  readonly deliver: Threads<typeof CHAT_MESSAGE_TYPES>['deliver'];
  readonly startFresh: (wired: WiredTx) => Promise<void>;
  readonly forgetMessage: (wired: WiredTx, messageID: string) => Promise<ForgottenMessage>;
}
