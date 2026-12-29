import type { OutputOf } from '@heynixie/contract';
import type { Draft } from '../composer/types.ts';

export type ThreadRead = OutputOf<'conversation.read-thread'>;

type ThreadSummary = OutputOf<'conversation.list'>['items'][number];

export type ThreadMessage = ThreadRead['messages'][number];

export type Participant = ThreadSummary['participants'][number];

export interface ThreadDraft {
  readonly draft: Draft;
  readonly membershipVersion: number | undefined;
}
