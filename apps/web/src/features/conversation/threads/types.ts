import type { OutputOf } from '@heynixie/contract';

export type ThreadRead = OutputOf<'conversation.read-thread'>;

type ThreadSummary = OutputOf<'conversation.list'>['items'][number];

export type ThreadMessage = ThreadRead['messages'][number];

export type Participant = ThreadSummary['participants'][number];
