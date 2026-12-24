import { hasLeftBehind } from './has-left-behind.ts';
import { BATCH_LIMIT, pickBatch } from './pick-batch.ts';
import type { Batch } from './pick-batch.ts';
import type { UnreadMessage } from './types.ts';

export interface UnreadFacts {
  readonly nowMs: number;
  readonly hasPendingWake: boolean;

  // The place in the log before which a message that is still unread had no room in a full request.
  readonly leftBeforeSeq: number;

  // The messages whose pictures fit one request. Left out, all do.
  readonly fittingIDs?: ReadonlySet<string>;
}

// What an idle thread does with its unread messages. open: the oldest of them open a turn, as many as one
// request takes. take: they hold no words any more, so they only count as read. leave: nothing starts a
// turn.
export type UnreadPlan =
  | {
      readonly kind: 'open';
      readonly batch: Batch;

      // None of them was due, so what is due still waits behind them.
      readonly owesTurn: boolean;
    }
  | { readonly kind: 'take'; readonly messages: readonly UnreadMessage[] }
  | { readonly kind: 'leave' };

// A message that starts no turn waits for one, and then a turn reads it.
export function pickUnread(unread: readonly UnreadMessage[], facts: UnreadFacts): UnreadPlan {
  const isDue = (message: UnreadMessage) =>
    message.wakesAtMs !== null && message.wakesAtMs <= facts.nowMs;

  const readable = unread.filter((message) => message.text !== null);
  const isLeft = hasLeftBehind(unread, facts);
  const isOpened = facts.hasPendingWake || isLeft || readable.some((message) => isDue(message));

  if (readable.length > 0 && isOpened) {
    const waiting = unread.findIndex((message) => message.text !== null && message.endsBatch);
    const isCut = isLeft && !facts.hasPendingWake && waiting !== -1;

    // Nothing woke the thread, so a brief behind what was left still waits.
    const taken = isCut ? unread.slice(0, waiting) : unread;
    const batch = pickBatch(taken, BATCH_LIMIT, facts.fittingIDs);
    const isWoken = readable.some((message) => isDue(message));

    return {
      kind: 'open',
      batch,
      owesTurn:
        isWoken && !batch.messages.some((message) => message.text !== null && isDue(message)),
    };
  }

  const empty = unread.filter((message) => message.text === null);

  return empty.length === 0 ? { kind: 'leave' } : { kind: 'take', messages: empty };
}
