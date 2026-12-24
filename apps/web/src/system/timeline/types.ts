// A message of a thread, as far as its place among the thread's notes goes. Each page says which of its
// messages open a turn, because a task's thread has other senders than the conversation.
export interface TimelineMessage {
  readonly messageID: string;
  readonly atMs: number;
  readonly place: 'opens-turn' | 'fresh-start' | 'in-turn';
}
