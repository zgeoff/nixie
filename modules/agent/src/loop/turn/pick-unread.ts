import type { UnreadMessage } from './types.ts';

export interface UnreadFacts {
  readonly nowMs: number;
  readonly wasUnread: (messageID: string) => boolean;

  // The user ended a turn of this step, which then opens no other for what came since.
  readonly isInterrupted: boolean;
  readonly hasPendingWake: boolean;
}

// What an idle thread does with its unread messages. open: they open a turn. take: they hold no
// words any more, so they only count as read. leave: nothing starts a turn.
export type UnreadPlan =
  | { readonly kind: 'open'; readonly messages: readonly UnreadMessage[] }
  | { readonly kind: 'take'; readonly messages: readonly UnreadMessage[] }
  | { readonly kind: 'leave' };

// A message that starts no turn waits for one, and then the turn reads every unread message. A step
// that was interrupted leaves what came since to the next step, which can be interrupted afresh.
export function pickUnread(unread: readonly UnreadMessage[], facts: UnreadFacts): UnreadPlan {
  const isDue = (message: UnreadMessage) =>
    message.wakesAtMs !== null && message.wakesAtMs <= facts.nowMs;

  const mustTake = unread.some((message) => isDue(message) && facts.wasUnread(message.messageID));

  if (facts.isInterrupted && !mustTake) {
    return { kind: 'leave' };
  }

  const readable = unread.filter((message) => message.text !== null);
  const isOpened = facts.hasPendingWake || readable.some((message) => isDue(message));

  if (readable.length > 0 && isOpened) {
    return { kind: 'open', messages: unread };
  }

  const empty = unread.filter((message) => message.text === null);

  return empty.length === 0 ? { kind: 'leave' } : { kind: 'take', messages: empty };
}
