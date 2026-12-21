import type { SubjectRef, WiredRead, WiredTx } from '@heynixie/kernel';
import type { Message } from '../types.ts';

export type ReadRecord = (
  wired: WiredRead,
  threadID: string,
  query: RecordQuery,
) => Promise<readonly RecordedMessage[]>;

export type ForgetMessage = (
  wired: WiredTx,
  threadID: string,
  messageID: string,
) => Promise<ForgottenMessage>;

// One page of a thread's record, oldest first. Pass at most one of after, before, isNewest and
// messageID: after and before page from a message, isNewest reads the last page, and messageID
// reads one message.
export interface RecordQuery {
  readonly after?: string;
  readonly before?: string;
  readonly isNewest?: true;
  readonly messageID?: string;

  // Only the forgotten messages.
  readonly isForgotten?: true;

  // Only the user's own messages.
  readonly isFromUser?: true;
  readonly limit: number;
}

// damaged: the store can't open what it says.
export interface RecordedMessage extends Message {
  readonly threadID: string;

  // The feature that delivered it, or the thread's runner for what the thread said.
  readonly sender: string;
  readonly state: 'present' | 'forgotten' | 'damaged';
}

export type ForgottenMessage =
  | {
      readonly kind: 'forgotten';
      readonly sender: string;

      // What the message copies, which a forget of the message leaves in place.
      readonly copies: readonly SubjectRef[];
    }
  | { readonly kind: 'already-forgotten' }
  | { readonly kind: 'not-found' };
