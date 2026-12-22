import type { TimelineNote } from '../../system/modules/types.ts';
import type { Message } from './types.ts';

type PlacedMessage = Pick<Message, 'messageID' | 'atMs' | 'author' | 'state'>;

// A note shows at the end of the turn it happened in: after the replies that follow the last
// message written before it, and above the line of a fresh start in its millisecond or later. A note
// older than every message shown waits for the earlier messages to load.
export function placeTimelineNotes(
  messages: readonly PlacedMessage[],
  notes: readonly TimelineNote[],
  youID: string,
): ReadonlyMap<string, readonly TimelineNote[]> {
  const placement = new Map<string, TimelineNote[]>();

  for (const note of notes.toSorted((first, second) => first.atMs - second.atMs)) {
    const messageID = findTurnEnd(messages, note.atMs, youID);

    if (messageID !== null) {
      placement.set(messageID, [...(placement.get(messageID) ?? []), note]);
    }
  }

  return placement;
}

function findTurnEnd(
  messages: readonly PlacedMessage[],
  atMs: number,
  youID: string,
): string | null {
  const start = messages.findLastIndex(
    (message) => message.atMs < atMs || (message.atMs === atMs && message.state !== 'fresh-start'),
  );

  if (start === -1) {
    return null;
  }

  const next = messages.findIndex(
    (message, index) =>
      index > start &&
      (message.state === 'fresh-start' ||
        (message.author.kind === 'actor' && message.author.actorID === youID)),
  );

  const end = next === -1 ? messages.length - 1 : next - 1;

  return messages[end]?.messageID ?? null;
}
