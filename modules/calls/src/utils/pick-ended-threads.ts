import { conversationTaskID } from '@heynixie/tasks/task';
import type { Call } from '../types';

export interface EndedThread {
  readonly thread: string;
  readonly wake: boolean;
}

// The thread that rang wakes once with the ring's outcome: on the answer, or on the end of a ring
// that nobody answered, unless the ring's own tool result told it. The end of a call the user
// started wakes the conversation.
export function pickEndedThreads(
  call: Pick<Call, 'state' | 'startedBy'>,
  ringingThread: string | null,
  isRingerTold: boolean,
): readonly EndedThread[] {
  if (call.startedBy === 'you') {
    return [{ thread: conversationTaskID, wake: true }];
  }

  const rang = ringingThread ?? conversationTaskID;
  const isRingerWoken = call.state === 'ringing' && !isRingerTold;

  if (rang === conversationTaskID) {
    return [{ thread: conversationTaskID, wake: isRingerWoken }];
  }

  return [
    { thread: conversationTaskID, wake: false },
    { thread: rang, wake: isRingerWoken },
  ];
}
