import { EVENTS_TYPE } from '../constants.ts';
import type { UnreadMessage } from './types.ts';

// The messages that wake nobody and that a full request left behind. The next turn opens for them,
// whatever else waits. One with a time starts a turn itself, a brief and what is behind it wait for the
// brief's time, and news opens no turn.
export function collectLeftBehind(
  unread: readonly UnreadMessage[],
  leftBeforeSeq: number,
): readonly UnreadMessage[] {
  const readable = unread.filter((message) => message.text !== null);
  const briefIndex = readable.findIndex((message) => message.endsBatch);
  const ahead = briefIndex === -1 ? readable : readable.slice(0, briefIndex);

  return ahead.filter(
    (message) =>
      message.wakesAtMs === null &&
      message.wakeLimitReached !== true &&
      message.messageType !== EVENTS_TYPE &&
      message.seq < leftBeforeSeq,
  );
}
