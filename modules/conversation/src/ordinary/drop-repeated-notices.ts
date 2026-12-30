import type { OrdinaryMessage } from './types.ts';

// A feature's notice that reached several agents at once stands in the inbox of each. The thread shows
// the copy that this way of paging comes to last, so the next page never starts with another.
export function dropRepeatedNotices(
  messages: readonly OrdinaryMessage[],
  isNewest: boolean,
): readonly OrdinaryMessage[] {
  const shown = new Map<string, OrdinaryMessage>();

  for (const message of isNewest ? messages.toReversed() : messages) {
    shown.set(formatNotice(message), message);
  }

  return messages.filter(
    (message) =>
      message.author.kind !== 'feature' ||
      message.words === null ||
      shown.get(formatNotice(message)) === message,
  );
}

function formatNotice(message: OrdinaryMessage): string {
  return JSON.stringify([message.atMs, message.author, message.words?.text]);
}
