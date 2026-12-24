import { collectLeftBehind } from './collect-left-behind.ts';
import { BATCH_LIMIT, pickBatch } from './pick-batch.ts';
import type { Batch } from './pick-batch.ts';
import type { UnreadMessage } from './types.ts';

export interface UnreadFacts {
  readonly nowMs: number;
  readonly hasPendingWake: boolean;

  // A pause leaves the thread to the user, so only a message of theirs that is due opens a turn.
  readonly isForUser: boolean;

  // The place in the log before which a message that is still unread had no room in a full request.
  readonly leftBeforeSeq: number;

  // The messages whose pictures fit one request. Left out, all do.
  readonly fittingIDs?: ReadonlySet<string>;
}

// What an idle thread does with its unread messages. open: the oldest of them open a turn, as many as one
// request takes. take: they hold no words any more, so they only count as read. leave: nothing starts a
// turn.
export type UnreadPlan =
  | { readonly kind: 'open'; readonly batch: Batch }
  | { readonly kind: 'take'; readonly messages: readonly UnreadMessage[] }
  | { readonly kind: 'leave' };

// A message that starts no turn waits for one, and then a turn reads it.
export function pickUnread(unread: readonly UnreadMessage[], facts: UnreadFacts): UnreadPlan {
  const isDue = (message: UnreadMessage) =>
    message.wakesAtMs !== null && message.wakesAtMs <= facts.nowMs;

  const readable = unread.filter((message) => message.text !== null);

  const isWoken =
    (facts.hasPendingWake && !facts.isForUser) ||
    readable.some((message) => isDue(message) && (message.isFromUser || !facts.isForUser));

  const isLeft = !facts.isForUser && collectLeftBehind(unread, facts.leftBeforeSeq).length > 0;

  if (readable.length > 0 && (isWoken || isLeft)) {
    const waiting = unread.findIndex((message) => message.text !== null && message.endsBatch);

    // Nothing woke the thread, so a brief behind what was left still waits.
    const taken = !isWoken && waiting !== -1 ? unread.slice(0, waiting) : unread;

    return { kind: 'open', batch: pickBatch(taken, BATCH_LIMIT, facts.fittingIDs) };
  }

  const empty = unread.filter((message) => message.text === null);

  return empty.length === 0 ? { kind: 'leave' } : { kind: 'take', messages: empty };
}
