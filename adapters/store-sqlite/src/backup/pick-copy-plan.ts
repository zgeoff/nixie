export interface SizedCopy {
  readonly name: string;
  readonly bytes: number;
}

export interface CopyFacts {
  // What the store's data takes in a new file.
  readonly dataBytes: number;
  readonly freeBytes: number;

  // Whether SQLite writes its temporary journals to the volume that holds the store.
  readonly holdsJournals: boolean;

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

// The copy takes the size of the data, and a rebuild after it can write as much to SQLite's log. The
// tenth is for the log's own frames and for what a migration adds.
const ROOM_PER_BYTE = 2.1;

// A rebuild runs in a savepoint, so SQLite saves each page that it changes to a journal as well.
const JOURNAL_PER_BYTE = 1;

// Which older copies must go before the store is copied, the oldest first and no more than the room
// takes. A refusal removes none, because that would not help.
export function pickCopyPlan(facts: CopyFacts): CopyPlan {
  const perByte = ROOM_PER_BYTE + (facts.holdsJournals ? JOURNAL_PER_BYTE : 0);
  const neededBytes = Math.ceil(facts.dataBytes * perByte);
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
