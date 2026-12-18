import type { Actor, SubjectID } from '@heynixie/kernel';
import type { OwnerSearch } from '@heynixie/search';
import type { VersionsTables } from '@heynixie/versions';

export type MemorySubject = 'owner' | 'shared' | 'self';

// owner: the owner wrote it. untrusted: any other actor wrote it.
export type Provenance = 'owner' | 'untrusted';

// What a version holds in clear for memory's own projection, so a rebuild over erased payloads gives
// the same rows. byOwner is absent on a change no actor chose, such as a lapse.
export interface MemoryClear {
  readonly subject?: MemorySubject | undefined;
  readonly provenance?: Provenance | undefined;
  readonly untilMs?: number | null | undefined;
  readonly byOwner?: boolean | undefined;
  readonly lapse?: true | undefined;
}

export interface FactsTable {
  readonly item_id: string;
  readonly version: number;
  readonly subject: MemorySubject;
  readonly provenance: Provenance;
  readonly until_ms: number | null;
}

interface NoticesTable {
  readonly change_id: string;
  readonly item_id: string;
  readonly seq: number;
}

export interface MemoryOwnTables {
  readonly memory_facts: FactsTable;
  readonly memory_notices: NoticesTable;
}

export type MemoryTables = VersionsTables<'memory', 'item'> & MemoryOwnTables;

export interface MemoryScope {
  readonly name: 'memory';
  readonly tables: MemoryTables;
  readonly subjects: 'memory.item';
}

export type MemorySearch = OwnerSearch;

export interface MemoryOptions {
  // The distribution passes search's share for the memory owner: memory feeds it, runs its encode
  // worker, and reads hits from it.
  readonly search: MemorySearch;

  // Its share for the phrases that bring items into a turn.
  readonly phrases: MemorySearch;

  // Whether an actor is the owner, whose changes need no notice.
  readonly isOwner: (actor: Actor) => boolean;
  readonly pinnedCoreTokens?: number;
}

type RefusalCode =
  | 'NOT_FOUND'
  | 'STALE_VERSION'
  | 'UNKNOWN_SOURCE'
  | 'TEXT_TOO_LONG'
  | 'INVISIBLE_CHARACTER'
  | 'UNTIL_PASSED'
  | 'PINNED_CORE_FULL'
  | 'NOT_ACTIVE'
  | 'NOT_RETIRED'
  | 'DAMAGED';

export interface MemoryRefusal {
  readonly code: RefusalCode;
  readonly message: string;
}

type ItemID = SubjectID<'memory.item'>;

export interface Written {
  readonly kind: 'written';
  readonly itemID: ItemID;
  readonly shortID: string;
  readonly version: number;
}

export type {
  HistoryVersion,
  ItemSearch,
  RecalledItem,
  ShownSource,
} from './operations/recalled-item-output.ts';

export type MemoryChange = 'remembered' | 'edited' | 'retired' | 'restored' | 'pinned' | 'unpinned';

// available: undo would reverse the change. undone: the owner undid it. changed-since: a later
// change to the item came first, so undo would undo nothing the owner can see.
export type UndoState = 'available' | 'undone' | 'changed-since';
