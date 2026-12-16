import type { MemoryNotice, Message } from '../types.ts';

// A notice shows at the end of the turn it happened in: after the replies that follow the last
// message written before it. A notice older than every message shown waits for the earlier
// messages to load.
export function buildNoticePlacement(
  messages: readonly Pick<Message, 'messageID' | 'atMs' | 'from'>[],
  notices: readonly MemoryNotice[],
): ReadonlyMap<string, readonly MemoryNotice[]> {
  const placement = new Map<string, MemoryNotice[]>();

  for (const notice of notices.toSorted((first, second) => first.atMs - second.atMs)) {
    const messageID = findTurnEnd(messages, notice.atMs);

    if (messageID !== null) {
      placement.set(messageID, [...(placement.get(messageID) ?? []), notice]);
    }
  }

  return placement;
}

function findTurnEnd(
  messages: readonly Pick<Message, 'messageID' | 'atMs' | 'from'>[],
  atMs: number,
): string | null {
  const start = messages.findLastIndex((message) => message.atMs <= atMs);

  if (start === -1) {
    return null;
  }

  const next = messages.findIndex((message, index) => index > start && message.from === 'owner');
  const end = next === -1 ? messages.length - 1 : next - 1;

  return messages[end]?.messageID ?? null;
}
