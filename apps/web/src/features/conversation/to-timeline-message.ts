import type { TimelineMessage } from '../../system/timeline/types.ts';
import type { Message } from './types.ts';

type PlacedMessage = Pick<Message, 'messageID' | 'atMs' | 'author' | 'state'>;

// In the conversation, only a message of yours opens a turn. What a task or a reminder sends joins the
// turn before it.
export function toTimelineMessage(message: PlacedMessage, youID: string): TimelineMessage {
  const isYours = message.author.kind === 'actor' && message.author.actorID === youID;
  const place = isYours ? 'opens-turn' : 'in-turn';

  return {
    messageID: message.messageID,
    atMs: message.atMs,
    place: message.state === 'fresh-start' ? 'fresh-start' : place,
  };
}
