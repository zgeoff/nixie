import type { OutputOf } from '@heynixie/contract';

// How the conversation stands under the holds of nixie. paused-by-nixie is a pause of all of nixie
// that the conversation was not let through.
export type HoldState = 'none' | 'paused' | 'stopped' | 'paused-by-nixie';

// A message of a thread, as far as its place among the thread's notes goes. Each page says which of its
// messages open a turn, because a task's thread has other senders than the conversation.
export interface TimelineMessage {
  readonly messageID: string;
  readonly atMs: number;
  readonly place: 'opens-turn' | 'incoming' | 'fresh-start' | 'in-turn';
}

export type ThreadLogMessage = Extract<
  OutputOf<'threads.read'>['entries'][number],
  { readonly messageID: string }
>;
