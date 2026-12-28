export interface SizedCopy {
  readonly name: string;
  readonly bytes: number;
}

export interface CopyFacts {
  // What the store's data takes in a new file.
  readonly dataBytes: number;
  readonly freeBytes: number;

  // The copies beside the store, newest first.
  readonly copies: readonly SizedCopy[];
}

export type CopyPlan =
  | { readonly kind: 'fits'; readonly removed: readonly SizedCopy[] }
  | {
      readonly kind: 'refused';
      readonly neededBytes: number;

      // What would be free with every older copy gone.
      readonly mostFreeBytes: number;
    };

// The upgrade after the copy can write every page of the data to SQLite's log before it clears that, so
// it needs as much room again. The last tenth is for the log's own frames and for what a migration
// adds.
const ROOM_PER_BYTE = 2.1;

// Which older copies must go before the store is copied, the oldest first and no more than the room
// takes. A refusal removes none, because that would not help.
export function pickCopyPlan(facts: CopyFacts): CopyPlan {
  const neededBytes = Math.ceil(facts.dataBytes * ROOM_PER_BYTE);
  const removed: SizedCopy[] = [];
  let freeBytes = facts.freeBytes;

  for (const copy of facts.copies.toReversed()) {
    if (freeBytes >= neededBytes) {
      break;
    }

    removed.push(copy);

    freeBytes += copy.bytes;
  }

  return freeBytes >= neededBytes
    ? { kind: 'fits', removed }
    : { kind: 'refused', neededBytes, mostFreeBytes: freeBytes };
}
