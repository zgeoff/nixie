import { EVENTS_TYPE } from '../constants.ts';
import type { UnreadMessage } from './types.ts';

// The most messages that one request takes, as in v1.
export const BATCH_LIMIT = 64;

export interface Batch {
  readonly messages: readonly UnreadMessage[];

  // A message ended the batch, so the request takes nothing more.
  readonly isEnded: boolean;
}

// The oldest unread messages that one request has room for, and no work behind one that ends its batch.
// A brief that wakes nobody takes the message that wakes the thread with it. An event is news, not work,
// so it takes no room, and those right behind the end come too.
export function pickBatch(
  unread: readonly UnreadMessage[],
  room: number,

  // The messages whose pictures fit the request. Left out, all do.
  fittingIDs?: ReadonlySet<string>,
): Batch {
  const messages: UnreadMessage[] = [];
  let left = room;
  let isEnding = false;
  let isEnded = false;

  for (const message of unread) {
    const hasWords = message.text !== null;
    const isShown = hasWords && message.messageType !== EVENTS_TYPE;

    if (isShown && (isEnded || left === 0)) {
      break;
    }

    if (isShown && fittingIDs?.has(message.messageID) === false) {
      return { messages, isEnded: true };
    }

    messages.push(message);

    left -= isShown ? 1 : 0;
    isEnding ||= hasWords && message.endsBatch;
    isEnded ||= isEnding && hasWords && message.wakesAtMs !== null;
  }

  return { messages, isEnded };
}
