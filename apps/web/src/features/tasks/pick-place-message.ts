import type { ThreadEntry } from './types.ts';

interface LoadedMessages {
  // oldest first
  readonly entries: readonly Pick<ThreadEntry, 'messageID' | 'atMs'>[];

  // whether the thread holds messages from before these
  readonly hasEarlier: boolean;
}

// The message that a link to a time opens at: the last one that had come by then. null while only an
// earlier page can hold it. In a thread that began later, it is the first.
export function pickPlaceMessage(loaded: LoadedMessages, atMs: number): string | null {
  const come = loaded.entries.findLast((entry) => entry.atMs <= atMs);

  if (come !== undefined) {
    return come.messageID;
  }

  return loaded.hasEarlier ? null : (loaded.entries[0]?.messageID ?? null);
}
