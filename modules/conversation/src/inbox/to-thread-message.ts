import type { ThreadMessage } from '@heynixie/agent';
import { ASSISTANT_SENDER, MESSAGE_SUBJECT_TYPE } from '../constants.ts';
import type { PageEntry } from '../messages/read-message-page.ts';

// A message the thread's own actor posted, or one delivered as the assistant sender, is the
// assistant's; another actor's is the owner's. A delivered message takes its sender's type from
// messageTypes when the map names the sender.
export function toThreadMessage(
  entry: PageEntry,
  assistantID: string,
  messageTypes: Readonly<Record<string, string>>,
): ThreadMessage {
  const message = entry.message;
  const author = message.author;
  const text = message.state === 'present' ? message.text : null;
  const source = { type: MESSAGE_SUBJECT_TYPE, id: message.messageID };

  const base = {
    messageID: message.messageID,
    atMs: message.atMs,
    text,
    source,
    ...(entry.shortID === null ? {} : { shortID: entry.shortID }),
  };

  if (author.kind === 'actor') {
    return author.actorID === assistantID
      ? { ...base, from: 'assistant' }
      : {
          ...base,
          from: 'owner',
          ...(entry.sessionLabel === undefined ? {} : { sessionLabel: entry.sessionLabel }),
          ...(entry.pasted === undefined ? {} : { pasted: entry.pasted }),
        };
  }

  if (author.sender === ASSISTANT_SENDER) {
    return { ...base, from: 'assistant' };
  }

  const messageType = messageTypes[author.sender];

  return {
    ...base,
    from: 'sender',
    sender: author.sender,
    ...(messageType === undefined ? {} : { messageType }),
  };
}
