import type { TimelineNote } from '../modules/types.ts';
import { sortValues } from '../utils/sort-values.ts';
import type { TimelineMessage } from './types.ts';

// A note shows at the end of the turn it happened in: after the replies that follow the last message
// written before it, and above the line of a fresh start in its millisecond or later. A note older
// than every message shown waits for the earlier messages to load.
export function placeTimelineNotes(
  messages: readonly TimelineMessage[],
  notes: readonly TimelineNote[],
): ReadonlyMap<string, readonly TimelineNote[]> {
  const placement = new Map<string, TimelineNote[]>();

  for (const note of sortValues(notes, (first, second) => first.atMs - second.atMs)) {
    const messageID = findTurnEnd(messages, note.atMs);

    if (messageID !== null) {
      placement.set(messageID, [...(placement.get(messageID) ?? []), note]);
    }
  }

  return placement;
}

function findTurnEnd(messages: readonly TimelineMessage[], atMs: number): string | null {
  const boundary = messages.findIndex(
    (message) => message.atMs === atMs && message.place === 'incoming',
  );

  const start = messages.findLastIndex(
    (message, index) =>
      message.atMs < atMs ||
      (message.atMs === atMs &&
        message.place !== 'fresh-start' &&
        (boundary === -1 || index < boundary)),
  );

  if (start === -1) {
    return null;
  }

  const next = messages.findIndex((message, index) => index > start && message.place !== 'in-turn');
  const end = next === -1 ? messages.length - 1 : next - 1;

  return messages[end]?.messageID ?? null;
}
