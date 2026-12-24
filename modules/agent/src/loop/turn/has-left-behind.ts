import { EVENTS_TYPE } from '../constants.ts';
import type { UnreadMessage } from './types.ts';

// Whether a full request left behind a message that wakes nobody. The next turn opens for it, whatever
// else waits. One with a time starts a turn itself, a brief and what is behind it wait for the brief's
// time, and news opens no turn.
export function hasLeftBehind(unread: readonly UnreadMessage[], leftBeforeSeq: number): boolean {
  const readable = unread.filter((message) => message.text !== null);
  const briefIndex = readable.findIndex((message) => message.endsBatch);
  const ahead = briefIndex === -1 ? readable : readable.slice(0, briefIndex);

  return ahead.some(
    (message) =>
      message.wakesAtMs === null &&
      message.messageType !== EVENTS_TYPE &&
      message.seq < leftBeforeSeq,
  );
}
