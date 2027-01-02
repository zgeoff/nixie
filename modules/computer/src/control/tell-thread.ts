import type { Delivered, Threads } from '@heynixie/threads';
import type { COMPUTER_MESSAGE_TYPES } from './computer-message-types.ts';

export interface TellPlan {
  readonly deliver: Threads<typeof COMPUTER_MESSAGE_TYPES>['deliver'];
  readonly ownerName: string;
}

// Tells the thread, or nobody for null. A thread that has ended takes nothing.
export async function tellThread(
  threadID: string | null,
  deliver: (threadID: string) => Promise<Delivered>,
): Promise<void> {
  if (threadID !== null) {
    await deliver(threadID);
  }
}

export function toSentenceStart(name: string): string {
  return `${name.charAt(0).toUpperCase()}${name.slice(1)}`;
}
