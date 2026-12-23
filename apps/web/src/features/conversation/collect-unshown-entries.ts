import type { UnsentEntry } from '../../system/unsent/types.ts';
import { pickPostedMessageID } from './pick-posted-message-id.ts';
import type { Message } from './types.ts';

export interface ShownConversation {
  readonly messages: readonly Message[];
  readonly hasEarlier: boolean;
  readonly youID: string;

  // When each entry was first shown, by its ID, as the time of the newest message shown then. nixie
  // sets the times of messages, so a browser whose clock is wrong compares them all the same.
  readonly shownSince: ReadonlyMap<string, number>;
}

// The entries that the conversation doesn't show as messages yet. The conversation can read a
// message before the answer to its post names it, so one of yours with the same words that came
// after the entry stands for the entry, once.
export function collectUnshownEntries(
  entries: readonly UnsentEntry[],
  shown: ShownConversation,
): readonly UnsentEntry[] {
  const ids = new Set(shown.messages.map((message) => message.messageID));
  const taken = new Set(entries.map((entry) => pickPostedMessageID(entry)));

  return entries.filter((entry) => {
    const messageID = pickPostedMessageID(entry);

    if (messageID !== null) {
      return !ids.has(messageID) && !isBeforeShown(entry, shown);
    }

    const sinceMs = shown.shownSince.get(entry.message.clientActionID);

    if (sinceMs === undefined || (entry.state !== 'sending' && entry.state !== 'waiting')) {
      return true;
    }

    const match = shown.messages.find(
      (message) =>
        message.atMs > sinceMs &&
        !taken.has(message.messageID) &&
        isYours(message, shown.youID) &&
        message.state === 'present' &&
        message.text === entry.message.text,
    );

    if (match === undefined) {
      return true;
    }

    taken.add(match.messageID);

    return false;
  });
}

// A message posted long ago, whose answer was lost, sits further up than the page has read.
function isBeforeShown(entry: UnsentEntry, shown: ShownConversation): boolean {
  const [oldest] = shown.messages;
  const sinceMs = shown.shownSince.get(entry.message.clientActionID);

  return shown.hasEarlier && oldest !== undefined && sinceMs !== undefined && sinceMs < oldest.atMs;
}

function isYours(message: Message, youID: string): boolean {
  return message.author.kind === 'actor' && message.author.actorID === youID;
}
