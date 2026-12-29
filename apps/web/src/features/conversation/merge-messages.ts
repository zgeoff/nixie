import type { Message } from './types.ts';

// The conversation as one list, oldest first: the pages read, then the messages a catch-up read.
// A message read twice keeps its first place and its latest state, and a forget nixie reported
// shows even on a copy read before it.
export function mergeMessages(
  pages: readonly Message[],
  live: readonly Message[],
  forgottenIDs: readonly string[],
): readonly Message[] {
  const byID = new Map<string, Message>();
  const forgotten = new Set(forgottenIDs);

  for (const message of [...pages, ...live]) {
    byID.set(message.messageID, message);

    if (message.state === 'forgotten') {
      forgotten.add(message.messageID);
    }
  }

  return [...byID.values()].map((message) => {
    const isForgotten =
      forgotten.has(message.messageID) ||
      (message.sourceMessageID !== undefined && forgotten.has(message.sourceMessageID));

    return isForgotten && message.state !== 'forgotten' ? toForgottenMessage(message) : message;
  });
}

function toForgottenMessage(message: Message): Message {
  return {
    messageID: message.messageID,
    atMs: message.atMs,
    author: message.author,
    ...(message.sourceMessageID === undefined ? {} : { sourceMessageID: message.sourceMessageID }),
    state: 'forgotten',
  };
}
