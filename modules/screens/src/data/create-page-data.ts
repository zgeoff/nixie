export type SourceReply =
  | {
      readonly kind: 'whole';
      readonly status: number;
      readonly type: string;
      readonly body: string;
      readonly fetchedAtMs: number;
    }

  // The rules or a check said no, or the site can't be reached.
  | { readonly kind: 'refused'; readonly code: 'REFUSED' | 'FAILED' };

export interface PageData {
  readonly read: (shownID: string, url: string) => SourceReply | null;
  readonly write: (shownID: string, url: string, reply: SourceReply) => void;

  // Drops what was fetched for every other shown thing.
  readonly keepOnly: (shownIDs: readonly string[]) => void;
}

// What nixie fetched for the pages on the screens, in memory.
export function createPageData(): PageData {
  const held = new Map<string, Map<string, SourceReply>>();

  return {
    read: (shownID, url) => held.get(shownID)?.get(url) ?? null,
    write: (shownID, url, reply) => {
      const replies = held.get(shownID) ?? new Map<string, SourceReply>();

      replies.set(url, reply);
      held.set(shownID, replies);
    },
    keepOnly: (shownIDs) => {
      for (const shownID of held.keys()) {
        if (!shownIDs.includes(shownID)) {
          held.delete(shownID);
        }
      }
    },
  };
}
