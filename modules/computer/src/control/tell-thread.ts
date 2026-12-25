import type { Delivered, Threads } from '@heynixie/threads';
import type { COMPUTER_MESSAGE_TYPES } from './computer-message-types.ts';

export interface TellPlan {
  readonly deliver: Threads<typeof COMPUTER_MESSAGE_TYPES>['deliver'];

  // The thread that hears of the desktop when no other asked.
  readonly threadID: string;
  readonly ownerName: string;
}

// Tells the thread that asked, or the plan's own when none did or that one has ended.
export async function tellThread(
  plan: TellPlan,
  threadID: string | null,
  deliver: (threadID: string) => Promise<Delivered>,
): Promise<void> {
  const delivered = await deliver(threadID ?? plan.threadID);

  if (delivered.kind !== 'accepted' && threadID !== null) {
    await deliver(plan.threadID);
  }
}

export function toSentenceStart(name: string): string {
  return `${name.charAt(0).toUpperCase()}${name.slice(1)}`;
}
