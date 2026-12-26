import type { RecordedMessage } from '@heynixie/threads';
import { ASSISTANT_SENDER } from '../../constants.ts';
import type { MessageAuthor } from '../schema/message-schema.ts';

// Who wrote a message of the conversation: an actor, the assistant, or a feature, with the thread it
// came from when that is another one, or the thread that a feature's own words tell of.
export function pickMessageAuthor(
  message: Pick<RecordedMessage, 'about' | 'from' | 'sender' | 'threadID'>,
): MessageAuthor {
  const from = message.from;

  if (from.kind === 'user' || from.kind === 'actor') {
    return { kind: 'actor', actorID: from.actorID };
  }

  if (from.kind !== 'thread') {
    return {
      kind: 'sender',
      sender: message.sender,
      ...(message.about === undefined ? {} : { threadID: message.about, isAbout: true }),
    };
  }

  return from.threadID === message.threadID
    ? { kind: 'sender', sender: ASSISTANT_SENDER }
    : { kind: 'sender', sender: message.sender, threadID: from.threadID };
}
