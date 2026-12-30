import type { OutputOf } from '@heynixie/contract';
import type { InboxID } from '../../../system/types.ts';
import type { Draft } from '../composer/types.ts';
import type { ThreadID } from '../types.ts';

export type ThreadRead = OutputOf<'conversation.read-thread'>;

type ThreadSummary = ThreadRead['thread'];

export type ThreadMessage = ThreadRead['messages'][number];

export interface Participant extends Omit<
  ThreadSummary['participants'][number],
  'threadID' | 'inboxID'
> {
  readonly threadID: ThreadID;
  readonly inboxID: InboxID;
}

export interface ThreadDraft {
  readonly draft: Draft;
  readonly membershipVersion: number | undefined;
}
