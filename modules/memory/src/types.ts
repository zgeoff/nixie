import type { Actor, SubjectID, WiredRead } from '@heynixie/kernel';
import type { SearchQueries } from '@heynixie/search';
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

export type MemorySearch = SearchQueries;

export interface MemoryOptions {
  // Whether an actor is the owner, whose changes need no notice.
  readonly isOwner: (actor: Actor) => boolean;

  // The user's configured name.
  readonly ownerName: string;
  readonly pinnedCoreTokens?: number;

  // Whether a thread may write the assistant's notes about itself. Left out: no thread may.
  readonly readOwnNotesGrant?: (wired: WiredRead, threadID: string) => Promise<boolean>;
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
  | 'UNCHANGED'
  | 'DAMAGED'
  | 'OWN_NOTES_NOT_ALLOWED';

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
