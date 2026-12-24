import type { ThreadMessage } from '../../types.ts';

// Where a renewal's messages end: at a message it holds, or just before one that comes after it.
export interface HistoryEnd {
  readonly messageID: string;
  readonly isIncluded: boolean;
}

// The readable messages up to the end, newest kept first until the next would pass the budget. A
// token is about 4 characters of text. A held message stays with the open turn, so it takes no room.
export function pickRecentMessages(
  messages: readonly ThreadMessage[],
  end: HistoryEnd | null,
  budgetTokens: number,
  heldIDs: ReadonlySet<string>,
): ThreadMessage[] {
  const index =
    end === null ? -1 : messages.findIndex((message) => message.messageID === end.messageID);

  const stop = end?.isIncluded === true ? index + 1 : index;
  const read = index === -1 ? [] : messages.slice(0, stop);
  const recent: ThreadMessage[] = [];
  let usedTokens = 0;

  for (const message of read.toReversed()) {
    if (message.text === null || heldIDs.has(message.messageID)) {
      continue;
    }

    const tokens = Math.ceil(message.text.length / 4);

    if (usedTokens + tokens > budgetTokens) {
      break;
    }

    usedTokens += tokens;

    recent.unshift(message);
  }

  return recent;
}
