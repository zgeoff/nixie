import type { TimelineMessage } from '../../system/timeline/types.ts';
import type { Message } from './types.ts';

type PlacedMessage = Pick<Message, 'messageID' | 'atMs' | 'author' | 'state'>;

// A reply from another thread can start the next turn. A notice about a thread stays with the turn that caused it.
export function toTimelineMessage(message: PlacedMessage, youID: string): TimelineMessage {
  const isYours = message.author.kind === 'actor' && message.author.actorID === youID;

  const isFromThread =
    message.author.kind === 'sender' &&
    message.author.threadID !== undefined &&
    message.author.isAbout !== true;

  const place = isYours ? 'opens-turn' : 'in-turn';
  const position = isFromThread ? 'incoming' : place;

  return {
    messageID: message.messageID,
    atMs: message.atMs,
    place: message.state === 'fresh-start' ? 'fresh-start' : position,
  };
}
