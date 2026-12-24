import type { ThreadMessage } from '../../types.ts';

// Where a renewal's messages end: at a message it holds, or just before one that comes after it.
export interface HistoryEnd {
  readonly messageID: string;
  readonly isIncluded: boolean;
}

export interface RecentLimits {
  readonly end: HistoryEnd | null;

  // The messages behind the end that belong in the history too, as the turn lost its own copy of each.
  readonly lostIDs: ReadonlySet<string>;
  readonly budgetTokens: number;
}

// The readable messages that belong in the history, newest kept first until the next would pass the
// budget. A token is about 4 characters of text.
export function pickRecentMessages(
  messages: readonly ThreadMessage[],
  limits: RecentLimits,
): ThreadMessage[] {
  const end = limits.end;

  const index =
    end === null ? -1 : messages.findIndex((message) => message.messageID === end.messageID);

  const stop = end?.isIncluded === true ? index + 1 : index;

  const read =
    index === -1
      ? []
      : messages.filter((message, place) => place < stop || limits.lostIDs.has(message.messageID));

  const recent: ThreadMessage[] = [];
  let usedTokens = 0;

  for (const message of read.toReversed()) {
    if (message.text === null) {
      continue;
    }

    const tokens = Math.ceil(message.text.length / 4);

    if (usedTokens + tokens > limits.budgetTokens) {
      break;
    }

    usedTokens += tokens;

    recent.unshift(message);
  }

  return recent;
}
