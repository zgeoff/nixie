import type { Definitions, Log, WriteTransaction } from '@heynixie/log/records';
import type { PlaceKeyFault } from './check-place-key';
import type { PlaceAddedBy, PlaceKey, PlaceLevel } from './types';

// A change of what a place may do, which the place rules and the mark carry together.
export interface PlaceLevelWrite {
  readonly key: PlaceKey;
  readonly level: Exclude<PlaceLevel, 'self'>;
  readonly addedBy: Extract<PlaceAddedBy, 'you' | 'card' | 'proposal'>;

  // Whether the change may lift a block. A card never does: only an approval of nixie's proposal
  // does, and it takes the passkey check.
  readonly isUnblocking: boolean;

  // Whether the change may lower a level. A card and a proposal only raise one.
  readonly isLowering: boolean;

  // the name of an entry that the change adds, or null
  readonly name?: string | null;
}

export type PlaceLevelResult =
  | {
      readonly status: 'added' | 'raised' | 'lowered' | 'unchanged';
      readonly placeID: string | null;
    }
  | { readonly status: 'blocked' }
  | { readonly status: 'refused'; readonly fault: PlaceKeyFault | 'key_held' };

export interface PlaceWriteContext {
  readonly log: Log;
  readonly definitions: () => Definitions;

  // Puts a definitions snapshot that holds the directory in force, in the transaction of the write
  // that changed it, because a call decides under the snapshot it started with. It throws when the
  // seed refuses, which rolls the write back, so a write is in force for the next call or not made.
  readonly runInForce: (tx: WriteTransaction) => Promise<void>;
}

export interface PlaceContext extends PlaceWriteContext {
  // Sets what a place may do: it adds or changes the entry and edits the place rules that give the
  // level, in the caller's transaction.
  readonly writeLevel: (tx: WriteTransaction, write: PlaceLevelWrite) => Promise<PlaceLevelResult>;
}
