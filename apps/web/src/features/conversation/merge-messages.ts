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

  for (const message of [...pages, ...live]) {
    byID.set(message.messageID, message);
  }

  const forgotten = new Set(forgottenIDs);

  return [...byID.values()].map((message) =>
    forgotten.has(message.messageID) && message.state !== 'forgotten'
      ? {
          messageID: message.messageID,
          atMs: message.atMs,
          author: message.author,
          state: 'forgotten',
        }
      : message,
  );
}
