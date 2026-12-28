import type { OutputOf } from '@heynixie/contract';

export type ThreadSummary = OutputOf<'conversation.find'>['items'][number];

export type ThreadState = ThreadSummary['state'];

// A page of a thread's history, with how the thread stands.
export type ThreadHistoryPage = Extract<
  OutputOf<'conversation.history'>,
  { readonly items: unknown }
>;
