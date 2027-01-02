import type { OutputOf } from '@heynixie/contract';
import type { InboxID } from '../../../system/types.ts';
import type { Draft } from '../composer/types.ts';
import type { ThreadID } from '../types.ts';

type WireThreadRead = OutputOf<'conversation.read-thread'>;

type WireThreadSummary = WireThreadRead['thread'];

export interface Participant extends Omit<
  WireThreadSummary['participants'][number],
  'threadID' | 'inboxID'
> {
  readonly threadID: ThreadID;
  readonly inboxID: InboxID;
}

interface ThreadSummary extends Omit<WireThreadSummary, 'threadID' | 'participants'> {
  readonly threadID: ThreadID;
  readonly participants: readonly Participant[];
}

export interface ThreadRead extends Omit<WireThreadRead, 'thread' | 'departedParticipants'> {
  readonly thread: ThreadSummary;
  readonly departedParticipants?: readonly Participant[];
}

export type ThreadMessage = ThreadRead['messages'][number];

export interface ThreadDraft {
  readonly draft: Draft;
  readonly membershipVersion: number | undefined;
}

export interface NewThreadChoices {
  readonly agentID: string;
  readonly model: string;
}
